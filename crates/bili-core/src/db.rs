use crate::error::Result;
use crate::models::{ArtistRecord, PlaylistRecord, TrackRecord, TrackTrim};
use rusqlite::{params, Connection};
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
    }
}
