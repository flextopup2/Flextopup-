import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from './usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'card' | 'compact';
  showFallback?: boolean;
}

function DownloadIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

export function PWAInstallButton({
  variant = 'card',
  showFallback = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (!showFallback) return null;
    return (
      <div className="pwa-installed-note">
        <small className="muted">
          FlexTopUp is already installed on this device.
        </small>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide((prev) => !prev);
  };

  if (!isInstallable && !isIOS && !showFallback) {
    return null;
  }

  const label = isInstallable
    ? 'Install app'
    : isIOS
      ? 'Install on iPhone'
      : 'How to install app';

  if (variant === 'compact') {
    return (
      <div className="pwa-compact-wrap">
        <button type="button" className="pwa-compact-btn" onClick={handleClick}>
          <DownloadIcon />
          <span>{label}</span>
        </button>
        {showGuide && !isInstallable && (
          <div className="pwa-guide">
            <div className="pwa-guide-head">
              <strong>Add FlexTopUp to your home screen</strong>
              <button
                type="button"
                className="link"
                onClick={() => setShowGuide(false)}
              >
                Close
              </button>
            </div>
            {isIOS ? (
              <ol>
                <li>Tap the <strong>Share</strong> icon in Safari.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> at the top right.</li>
              </ol>
            ) : (
              <ol>
                <li>Open your live FlexTopUp link directly in <strong>Chrome</strong> or <strong>Safari</strong>.</li>
                <li>Tap the browser menu (<strong>⋮</strong> or Share icon).</li>
                <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
              </ol>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pwa-card">
      <div className="pwa-card-main">
        <img
          src="./pwa-192x192.png"
          alt="FlexTopUp app icon"
          className="pwa-card-icon"
          width={44}
          height={44}
        />
        <div className="pwa-card-copy">
          <strong>Download FlexTopUp app</strong>
          <small>
            {isInstallable
              ? 'Add to your phone for one-tap access and full-screen view.'
              : isIOS
                ? 'Install from Safari to keep FlexTopUp on your home screen.'
                : 'Open the live link in Chrome or Safari to install on your phone.'}
          </small>
        </div>
      </div>
      <button type="button" className="pwa-install-btn" onClick={handleClick}>
        <DownloadIcon />
        <span>{label}</span>
      </button>
      {showGuide && !isInstallable && (
        <div className="pwa-guide">
          <div className="pwa-guide-head">
            <strong>Install steps</strong>
            <button
              type="button"
              className="link"
              onClick={() => setShowGuide(false)}
            >
              Hide
            </button>
          </div>
          {isIOS ? (
            <ol>
              <li>Tap the <strong>Share</strong> button at the bottom of Safari.</li>
              <li>Scroll and tap <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> to finish.</li>
            </ol>
          ) : (
            <ol>
              <li>Open the live FlexTopUp website directly in <strong>Chrome</strong>.</li>
              <li>Tap the <strong>⋮</strong> menu in the top-right corner.</li>
              <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <strong>You are offline</strong>
      <span>Reconnect to fund your wallet, buy data, or send transfers.</span>
    </div>
  );
}
