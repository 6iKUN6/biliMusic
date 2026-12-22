use crate::error::Result;
use crate::models::{
    ArtistRecord, BackupImportSummary, LocalBackupData, PlayHistoryItem, PlaylistRecord,
    TrackRecord, TrackTrim,
};
use rusqlite::{params, Connection};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub struct LocalDb {
    conn: Mutex<Connection>,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl LocalDb {
    pub fn open<P: AsRef<Path>>(path: P) -> Result<Self> {
        if let Some(parent) = path.as_ref().parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute_batch(
            "
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT,
                cover TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                bvid TEXT NOT NULL,
                aid INTEGER,
                cid INTEGER NOT NULL,
                title TEXT NOT NULL,
                subtitle TEXT,
                author TEXT NOT NULL,
                cover TEXT NOT NULL,
                duration INTEGER NOT NULL,
                page INTEGER NOT NULL,
                added_at INTEGER NOT NULL,
                PRIMARY KEY (playlist_id, track_id),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS track_trims (
                track_id TEXT PRIMARY KEY,
                start_sec REAL,
                end_sec REAL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS favorite_artists (
                mid INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                face TEXT NOT NULL,
                sign TEXT,
                added_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS search_history (
                keyword TEXT PRIMARY KEY,
                searched_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS play_history (
                track_id TEXT PRIMARY KEY,
                bvid TEXT NOT NULL,
                aid INTEGER,
                cid INTEGER NOT NULL,
                title TEXT NOT NULL,
                subtitle TEXT,
                author TEXT NOT NULL,
                author_mid INTEGER,
                cover TEXT NOT NULL,
                duration INTEGER NOT NULL,
                page INTEGER NOT NULL,
                played_at INTEGER NOT NULL,
                play_count INTEGER NOT NULL DEFAULT 1
            );
            ",
        )?;

        // Seed a default favorite playlist on first launch
        let count: i64 =
            conn.query_row("SELECT COUNT(*) FROM playlists", [], |row| row.get(0))?;
        if count == 0 {
            let ts = now_millis();
            conn.execute(
                "INSERT INTO playlists (id, name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params!["favorites", "我喜欢的音乐", "默认本地收藏歌单", ts, ts],
            )?;
        }

        Ok(())
    }

    pub fn list_playlists(&self) -> Result<Vec<PlaylistRecord>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, name, description, cover, created_at, updated_at FROM playlists ORDER BY created_at ASC",
        )?;

        let playlists: Vec<(String, String, Option<String>, Option<String>, i64, i64)> = stmt
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        let mut track_stmt = conn.prepare(
            "SELECT track_id, bvid, aid, cid, title, subtitle, author, cover, duration, page
             FROM playlist_tracks
             WHERE playlist_id = ?1
             ORDER BY added_at ASC",
        )?;

        let mut result = Vec::with_capacity(playlists.len());
        for (id, name, description, cover, created_at, updated_at) in playlists {
            let tracks = track_stmt
                .query_map(params![&id], |row| {
                    Ok(TrackRecord {
                        id: row.get(0)?,
                        bvid: row.get(1)?,
                        aid: row.get::<_, Option<i64>>(2)?.map(|v| v as u64),
                        cid: row.get::<_, i64>(3)? as u64,
                        title: row.get(4)?,
                        subtitle: row.get(5)?,
                        author: row.get(6)?,
                        author_mid: None,
                        cover: row.get(7)?,
                        duration: row.get::<_, i64>(8)? as u64,
                        page: row.get::<_, i64>(9)? as u32,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;

            let effective_cover = cover.or_else(|| tracks.first().map(|t| t.cover.clone()));
            result.push(PlaylistRecord {
                id,
                name,
                description,
                cover: effective_cover,
                tracks,
                created_at,
                updated_at,
            });
        }

        Ok(result)
    }

    pub fn create_playlist(
        &self,
        name: &str,
        description: Option<&str>,
    ) -> Result<PlaylistRecord> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let id = Uuid::new_v4().to_string();
        let ts = now_millis();
        conn.execute(
            "INSERT INTO playlists (id, name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![&id, name, description, ts, ts],
        )?;

        Ok(PlaylistRecord {
            id,
            name: name.to_string(),
            description: description.map(|s| s.to_string()),
            cover: None,
            tracks: Vec::new(),
            created_at: ts,
            updated_at: ts,
        })
    }

    pub fn delete_playlist(&self, playlist_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])?;
        Ok(())
    }

    pub fn rename_playlist(&self, playlist_id: &str, new_name: &str) -> Result<()> {
        let trimmed = new_name.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "UPDATE playlists SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![trimmed, ts, playlist_id],
        )?;
        Ok(())
    }

    pub fn add_tracks_to_playlist(&self, playlist_id: &str, tracks: &[TrackRecord]) -> Result<()> {
        if tracks.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock().expect("db mutex poisoned");
        let tx = conn.transaction()?;
        let base_ts = now_millis();
        for (idx, track) in tracks.iter().enumerate() {
            tx.execute(
                "INSERT OR REPLACE INTO playlist_tracks
                 (playlist_id, track_id, bvid, aid, cid, title, subtitle, author, cover, duration, page, added_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    playlist_id,
                    track.id,
                    track.bvid,
                    track.aid.map(|v| v as i64),
                    track.cid as i64,
                    track.title,
                    track.subtitle,
                    track.author,
                    track.cover,
                    track.duration as i64,
                    track.page as i64,
                    base_ts + idx as i64,
                ],
            )?;
        }
        tx.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![base_ts, playlist_id],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn add_track_to_playlist(&self, playlist_id: &str, track: &TrackRecord) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "INSERT OR REPLACE INTO playlist_tracks
                (playlist_id, track_id, bvid, aid, cid, title, subtitle, author, cover, duration, page, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                playlist_id,
                &track.id,
                &track.bvid,
                track.aid.map(|v| v as i64),
                track.cid as i64,
                &track.title,
                &track.subtitle,
                &track.author,
                &track.cover,
                track.duration as i64,
                track.page as i64,
                ts,
            ],
        )?;
        conn.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![ts, playlist_id],
        )?;
        Ok(())
    }

    pub fn remove_track_from_playlist(&self, playlist_id: &str, track_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
            params![playlist_id, track_id],
        )?;
        conn.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![ts, playlist_id],
        )?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_track_trim(&self, track_id: &str) -> Result<Option<TrackTrim>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT track_id, start_sec, end_sec FROM track_trims WHERE track_id = ?1",
        )?;
        let mut rows = stmt.query(params![track_id])?;
        if let Some(row) = rows.next()? {
            Ok(Some(TrackTrim {
                track_id: row.get(0)?,
                start_sec: row.get(1)?,
                end_sec: row.get(2)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn set_track_trim(
        &self,
        track_id: &str,
        start_sec: Option<f64>,
        end_sec: Option<f64>,
    ) -> Result<TrackTrim> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "INSERT OR REPLACE INTO track_trims (track_id, start_sec, end_sec, updated_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![track_id, start_sec, end_sec, ts],
        )?;
        Ok(TrackTrim {
            track_id: track_id.to_string(),
            start_sec,
            end_sec,
        })
    }

    pub fn clear_track_trim(&self, track_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "DELETE FROM track_trims WHERE track_id = ?1",
            params![track_id],
        )?;
        Ok(())
    }

    pub fn list_favorite_artists(&self) -> Result<Vec<ArtistRecord>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT mid, name, face, sign FROM favorite_artists ORDER BY added_at DESC",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok(ArtistRecord {
                    mid: row.get::<_, i64>(0)? as u64,
                    name: row.get(1)?,
                    face: row.get(2)?,
                    sign: row.get(3)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_favorite_artist(&self, artist: &ArtistRecord) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "INSERT OR REPLACE INTO favorite_artists (mid, name, face, sign, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                artist.mid as i64,
                &artist.name,
                &artist.face,
                &artist.sign,
                ts,
            ],
        )?;
        Ok(())
    }

    pub fn remove_favorite_artist(&self, mid: u64) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "DELETE FROM favorite_artists WHERE mid = ?1",
            params![mid as i64],
        )?;
        Ok(())
    }

    pub fn list_search_history(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT keyword FROM search_history ORDER BY searched_at DESC LIMIT 16",
        )?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn add_search_history(&self, keyword: &str) -> Result<()> {
        let trimmed = keyword.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "INSERT OR REPLACE INTO search_history (keyword, searched_at) VALUES (?1, ?2)",
            params![trimmed, ts],
        )?;
        Ok(())
    }

    pub fn remove_search_history(&self, keyword: &str) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "DELETE FROM search_history WHERE keyword = ?1",
            params![keyword],
        )?;
        Ok(())
    }

    pub fn clear_search_history(&self) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute("DELETE FROM search_history", [])?;
        Ok(())
    }

    pub fn record_play_history(&self, track: &TrackRecord) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let ts = now_millis();
        conn.execute(
            "INSERT INTO play_history
             (track_id, bvid, aid, cid, title, subtitle, author, author_mid, cover, duration, page, played_at, play_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1)
             ON CONFLICT(track_id) DO UPDATE SET
                bvid = excluded.bvid,
                aid = COALESCE(excluded.aid, play_history.aid),
                cid = excluded.cid,
                title = excluded.title,
                subtitle = excluded.subtitle,
                author = excluded.author,
                author_mid = COALESCE(excluded.author_mid, play_history.author_mid),
                cover = excluded.cover,
                duration = excluded.duration,
                page = excluded.page,
                played_at = excluded.played_at,
                play_count = play_history.play_count + 1",
            params![
                track.id,
                track.bvid,
                track.aid.map(|v| v as i64),
                track.cid as i64,
                track.title,
                track.subtitle,
                track.author,
                track.author_mid.map(|v| v as i64),
                track.cover,
                track.duration as i64,
                track.page as i64,
                ts,
            ],
        )?;
        // Keep the latest 200 distinct tracks
        conn.execute(
            "DELETE FROM play_history
             WHERE track_id NOT IN (
                 SELECT track_id FROM play_history ORDER BY played_at DESC LIMIT 200
             )",
            [],
        )?;
        Ok(())
    }

    pub fn list_play_history(&self, limit: usize) -> Result<Vec<PlayHistoryItem>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let lim = limit.clamp(1, 200) as i64;
        let mut stmt = conn.prepare(
            "SELECT track_id, bvid, aid, cid, title, subtitle, author, author_mid, cover, duration, page, played_at, play_count
             FROM play_history
             ORDER BY played_at DESC
             LIMIT ?1",
        )?;
        let rows = stmt
            .query_map(params![lim], |row| {
                Ok(PlayHistoryItem {
                    track: TrackRecord {
                        id: row.get(0)?,
                        bvid: row.get(1)?,
                        aid: row.get::<_, Option<i64>>(2)?.map(|v| v as u64),
                        cid: row.get::<_, i64>(3)? as u64,
                        title: row.get(4)?,
                        subtitle: row.get(5)?,
                        author: row.get(6)?,
                        author_mid: row.get::<_, Option<i64>>(7)?.map(|v| v as u64),
                        cover: row.get(8)?,
                        duration: row.get::<_, i64>(9)? as u64,
                        page: row.get::<_, i64>(10)? as u32,
                    },
                    played_at: row.get(11)?,
                    play_count: row.get::<_, i64>(12)?.max(1) as u32,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn remove_play_history(&self, track_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "DELETE FROM play_history WHERE track_id = ?1",
            params![track_id],
        )?;
        Ok(())
    }

    pub fn clear_play_history(&self) -> Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute("DELETE FROM play_history", [])?;
        Ok(())
    }

    pub fn export_backup(&self) -> Result<LocalBackupData> {
        let playlists = self.list_playlists()?;
        let favorite_artists = self.list_favorite_artists()?;
        let play_history = self.list_play_history(200)?;
        let search_history = self.list_search_history()?;

        let (track_trims, settings) = {
            let conn = self.conn.lock().expect("db mutex poisoned");
            let mut trim_stmt = conn.prepare(
                "SELECT track_id, start_sec, end_sec FROM track_trims ORDER BY updated_at DESC",
            )?;
            let trims = trim_stmt
                .query_map([], |row| {
                    Ok(TrackTrim {
                        track_id: row.get(0)?,
                        start_sec: row.get(1)?,
                        end_sec: row.get(2)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;

            let mut set_stmt = conn.prepare("SELECT key, value FROM settings")?;
            let mut map = HashMap::new();
            for row in set_stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
                let (k, v) = row?;
                map.insert(k, v);
            }
            (trims, map)
        };

        Ok(LocalBackupData {
            version: 1,
            exported_at: now_millis(),
            playlists,
            favorite_artists,
            track_trims,
            play_history,
            search_history,
            settings,
        })
    }

    pub fn import_backup(&self, backup: &LocalBackupData) -> Result<BackupImportSummary> {
        let mut conn = self.conn.lock().expect("db mutex poisoned");
        let tx = conn.transaction()?;
        let now = now_millis();

        let mut playlists_imported = 0usize;
        let mut tracks_imported = 0usize;
        for pl in &backup.playlists {
            if pl.id.trim().is_empty() || pl.name.trim().is_empty() {
                continue;
            }
            let created = if pl.created_at > 0 { pl.created_at } else { now };
            let updated = if pl.updated_at > 0 { pl.updated_at } else { now };
            tx.execute(
                "INSERT INTO playlists (id, name, description, cover, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    description = COALESCE(excluded.description, playlists.description),
                    cover = COALESCE(excluded.cover, playlists.cover),
                    updated_at = MAX(playlists.updated_at, excluded.updated_at)",
                params![pl.id, pl.name, pl.description, pl.cover, created, updated],
            )?;
            playlists_imported += 1;

            for (idx, t) in pl.tracks.iter().enumerate() {
                if t.id.trim().is_empty() || t.bvid.trim().is_empty() {
                    continue;
                }
                tx.execute(
                    "INSERT OR REPLACE INTO playlist_tracks
                     (playlist_id, track_id, bvid, aid, cid, title, subtitle, author, cover, duration, page, added_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![
                        pl.id,
                        t.id,
                        t.bvid,
                        t.aid.map(|v| v as i64),
                        t.cid as i64,
                        t.title,
                        t.subtitle,
                        t.author,
                        t.cover,
                        t.duration as i64,
                        t.page as i64,
                        created + idx as i64,
                    ],
                )?;
                tracks_imported += 1;
            }
        }

        let mut artists_imported = 0usize;
        for a in &backup.favorite_artists {
            if a.mid == 0 || a.name.trim().is_empty() {
                continue;
            }
            tx.execute(
                "INSERT INTO favorite_artists (mid, name, face, sign, added_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(mid) DO UPDATE SET
                    name = excluded.name,
                    face = CASE WHEN excluded.face != '' THEN excluded.face ELSE favorite_artists.face END,
                    sign = COALESCE(excluded.sign, favorite_artists.sign)",
                params![a.mid as i64, a.name, a.face, a.sign, now],
            )?;
            artists_imported += 1;
        }

        let mut trims_imported = 0usize;
        for trim in &backup.track_trims {
            if trim.track_id.trim().is_empty() {
                continue;
            }
            tx.execute(
                "INSERT OR REPLACE INTO track_trims (track_id, start_sec, end_sec, updated_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![trim.track_id, trim.start_sec, trim.end_sec, now],
            )?;
            trims_imported += 1;
        }

        let mut history_imported = 0usize;
        for item in &backup.play_history {
            let t = &item.track;
            if t.id.trim().is_empty() || t.bvid.trim().is_empty() {
                continue;
            }
            let played_at = if item.played_at > 0 { item.played_at } else { now };
            let count = item.play_count.max(1) as i64;
            tx.execute(
                "INSERT INTO play_history
                 (track_id, bvid, aid, cid, title, subtitle, author, author_mid, cover, duration, page, played_at, play_count)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT(track_id) DO UPDATE SET
                    played_at = MAX(play_history.played_at, excluded.played_at),
                    play_count = MAX(play_history.play_count, excluded.play_count),
                    author_mid = COALESCE(excluded.author_mid, play_history.author_mid)",
                params![
                    t.id,
                    t.bvid,
                    t.aid.map(|v| v as i64),
                    t.cid as i64,
                    t.title,
                    t.subtitle,
                    t.author,
                    t.author_mid.map(|v| v as i64),
                    t.cover,
                    t.duration as i64,
                    t.page as i64,
                    played_at,
                    count,
                ],
            )?;
            history_imported += 1;
        }

        for (idx, kw) in backup.search_history.iter().enumerate() {
            let trimmed = kw.trim();
            if trimmed.is_empty() {
                continue;
            }
            tx.execute(
                "INSERT OR IGNORE INTO search_history (keyword, searched_at) VALUES (?1, ?2)",
                params![trimmed, now - idx as i64],
            )?;
        }

        let mut settings_imported = 0usize;
        for (k, v) in &backup.settings {
            if k.trim().is_empty() {
                continue;
            }
            tx.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                params![k, v],
            )?;
            settings_imported += 1;
        }

        tx.commit()?;

        Ok(BackupImportSummary {
            playlists_imported,
            tracks_imported,
            artists_imported,
            history_imported,
            trims_imported,
            settings_imported,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_playlist_crud_and_settings() {
        let db = LocalDb::open_in_memory().expect("in-memory db");
        let initial = db.list_playlists().unwrap();
        assert_eq!(initial.len(), 1);
        assert_eq!(initial[0].id, "favorites");

        let created = db.create_playlist("深夜循环", Some("适合写代码")).unwrap();
        let track = TrackRecord {
            id: "BV1xx411c7mD_12345".into(),
            bvid: "BV1xx411c7mD".into(),
            aid: Some(100),
            cid: 12345,
            title: "测试歌曲".into(),
            subtitle: None,
            author: "测试UP".into(),
            author_mid: Some(42),
            cover: "https://example.com/cover.jpg".into(),
            duration: 215,
            page: 1,
        };

        db.add_track_to_playlist(&created.id, &track).unwrap();
        let all = db.list_playlists().unwrap();
        let found = all.iter().find(|p| p.id == created.id).unwrap();
        assert_eq!(found.tracks.len(), 1);
        assert_eq!(found.tracks[0].title, "测试歌曲");

        db.remove_track_from_playlist(&created.id, &track.id).unwrap();
        let after_remove = db.list_playlists().unwrap();
        let found = after_remove.iter().find(|p| p.id == created.id).unwrap();
        assert!(found.tracks.is_empty());

        db.delete_playlist(&created.id).unwrap();
        assert_eq!(db.list_playlists().unwrap().len(), 1);

        assert_eq!(db.get_setting("sync_bili_history").unwrap(), None);
        db.set_setting("sync_bili_history", "true").unwrap();
        assert_eq!(
            db.get_setting("sync_bili_history").unwrap().as_deref(),
            Some("true")
        );

        assert!(db.get_track_trim("BV1xx411c7mD_12345").unwrap().is_none());
        db.set_track_trim("BV1xx411c7mD_12345", Some(12.5), Some(200.0))
            .unwrap();
        let trim = db.get_track_trim("BV1xx411c7mD_12345").unwrap().unwrap();
        assert_eq!(trim.start_sec, Some(12.5));
        assert_eq!(trim.end_sec, Some(200.0));
        db.clear_track_trim("BV1xx411c7mD_12345").unwrap();
        assert!(db.get_track_trim("BV1xx411c7mD_12345").unwrap().is_none());

        let artist = ArtistRecord {
            mid: 123456,
            name: "测试音乐UP".into(),
            face: "https://example.com/face.jpg".into(),
            sign: Some("翻唱 / 原创".into()),
        };
        db.save_favorite_artist(&artist).unwrap();
        let artists = db.list_favorite_artists().unwrap();
        assert_eq!(artists.len(), 1);
        assert_eq!(artists[0].name, "测试音乐UP");
        db.remove_favorite_artist(123456).unwrap();
        assert!(db.list_favorite_artists().unwrap().is_empty());

        db.add_search_history("周杰伦").unwrap();
        db.add_search_history("晴天").unwrap();
        let hist = db.list_search_history().unwrap();
        assert_eq!(hist.len(), 2);
        db.remove_search_history("周杰伦").unwrap();
        assert_eq!(db.list_search_history().unwrap(), vec!["晴天"]);
        db.clear_search_history().unwrap();
        assert!(db.list_search_history().unwrap().is_empty());

        // Play history
        db.record_play_history(&track).unwrap();
        db.record_play_history(&track).unwrap();
        let play_hist = db.list_play_history(50).unwrap();
        assert_eq!(play_hist.len(), 1);
        assert_eq!(play_hist[0].play_count, 2);
        assert_eq!(play_hist[0].track.author_mid, Some(42));

        // Backup export & import into a fresh DB
        db.save_favorite_artist(&artist).unwrap();
        db.add_track_to_playlist("favorites", &track).unwrap();
        let backup = db.export_backup().unwrap();
        assert_eq!(backup.favorite_artists.len(), 1);
        assert_eq!(backup.play_history.len(), 1);

        let db2 = LocalDb::open_in_memory().expect("second in-memory db");
        let summary = db2.import_backup(&backup).unwrap();
        assert_eq!(summary.artists_imported, 1);
        assert_eq!(summary.history_imported, 1);
        assert_eq!(db2.list_favorite_artists().unwrap().len(), 1);
        assert_eq!(db2.list_play_history(50).unwrap().len(), 1);
        assert_eq!(db2.list_playlists().unwrap()[0].tracks.len(), 1);

        db2.remove_play_history(&track.id).unwrap();
        assert!(db2.list_play_history(50).unwrap().is_empty());
    }
}
