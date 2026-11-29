export function getSessionDeviceName(userAgent?: string): string | null {
  if (!userAgent) return null;

  const browser = [
    [/Edg(?:e|A|iOS)?\//i, 'Edge'],
    [/OPR\/|Opera/i, 'Opera'],
    [/SamsungBrowser\//i, 'Samsung Internet'],
    [/Firefox\/|FxiOS\//i, 'Firefox'],
    [/Chrome\/|CriOS\//i, 'Chrome'],
    [/Safari\//i, 'Safari'],
  ] as const;
  const platform = [
    [/iPhone|iPad|iPod/i, 'iOS'],
    [/Android/i, 'Android'],
    [/Windows/i, 'Windows'],
    [/CrOS/i, 'ChromeOS'],
    [/Macintosh|Mac OS X/i, 'macOS'],
    [/Linux/i, 'Linux'],
  ] as const;

  const browserName = browser.find(([pattern]) => pattern.test(userAgent))?.[1];
  const platformName = platform.find(([pattern]) => pattern.test(userAgent))?.[1];
  return browserName && platformName
    ? `${browserName} (${platformName})`
    : browserName ?? platformName ?? null;
}
