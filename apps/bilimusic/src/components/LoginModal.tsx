import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ExternalLink, RefreshCw, Smartphone } from 'lucide-react';
import { Button, Modal } from '@bili-music/ui';
import { isMobileDevice, openBiliAppLogin } from '../lib/nativeMedia';
import { biliApi } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
}

export function LoginModal({ open, onClose }: LoginModalProps) {
  const setUser = usePlayerStore((s) => s.setUser);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loginUrl, setLoginUrl] = useState<string>('');
  const [qrcodeKey, setQrcodeKey] = useState<string>('');
  const [statusText, setStatusText] = useState<string>('正在生成二维码...');
  const [expired, setExpired] = useState(false);
  const isMobile = isMobileDevice();

  const loadQr = async () => {
    setExpired(false);
    setQrDataUrl('');
    setLoginUrl('');
    setStatusText('正在生成二维码...');
    try {
      const data = await biliApi.generateLoginQr();
      const imgUrl = await QRCode.toDataURL(data.url, {
        width: 200,
        margin: 2,
        color: { dark: '#18191C', light: '#FFFFFF' },
      });
      setQrDataUrl(imgUrl);
      setLoginUrl(data.url);
      setQrcodeKey(data.qrcodeKey);
      setStatusText(
        isMobile ? '点击下方按钮跳转 B站 App 确认登录' : '请使用哔哩哔哩 App 扫码登录'
      );
    } catch (err) {
      setStatusText(`获取二维码失败：${err}`);
    }
  };

  const handleJumpBiliApp = () => {
    if (!loginUrl) return;
    openBiliAppLogin(loginUrl);
    setStatusText('已拉起 B站 App，确认登录后切回本应用即可');
  };

  useEffect(() => {
    if (open) {
      void loadQr();
    } else {
      setQrcodeKey('');
    }
  }, [open]);

  useEffect(() => {
    if (!open || !qrcodeKey || expired) return;

    const timer = window.setInterval(async () => {
      try {
        const res = await biliApi.pollLoginQr(qrcodeKey);
        if (res.loggedIn) {
          setUser(res.user);
          onClose();
        } else if (res.code === 86090) {
          setStatusText('已扫码，请在手机上点击确认登录');
        } else if (res.code === 86038) {
          setExpired(true);
          setStatusText('二维码已过期，请点击刷新');
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [open, qrcodeKey, expired, onClose, setUser]);

  return (
    <Modal open={open} onClose={onClose} title="登录哔哩哔哩账号">
      <div className="flex flex-col items-center py-2 text-center">
        {isMobile && loginUrl && !expired && (
          <Button
            variant="primary"
            size="md"
            icon={<ExternalLink className="h-4 w-4" />}
            onClick={handleJumpBiliApp}
            className="mb-4 w-full max-w-[260px] rounded-full"
          >
            一键跳转 B站 App 登录
          </Button>
        )}

        <div className="relative flex h-44 w-44 sm:h-52 sm:w-52 items-center justify-center rounded-2xl border border-[var(--bm-border)] bg-white p-2 shadow-sm">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="Bilibili QR" className="h-full w-full rounded-xl" />
          ) : (
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--bm-brand)] border-t-transparent" />
          )}

          {expired && (
            <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-white/90">
              <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={loadQr}>
                刷新二维码
              </Button>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center gap-1.5 text-sm font-medium text-[var(--bm-text-primary)]">
          <Smartphone className="h-4 w-4 text-[var(--bm-brand)]" />
          <span>{statusText}</span>
        </div>

        <p className="mt-2 text-xs text-[var(--bm-text-muted)]">
          登录后可解锁更高音质及个人收藏夹同步；你也可以继续以游客模式免费使用。
        </p>

        <div className="mt-5 flex gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            继续游客模式
          </Button>
          <Button variant="soft" size="sm" onClick={loadQr}>
            重新生成
          </Button>
        </div>
      </div>
    </Modal>
  );
}
