import { ImageResponse } from 'next/og';
import { siteName, slogan } from '@/lib/site';

export const alt = `${siteName} — ${slogan}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The picture that chats and social networks show next to a link. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: 96,
        background: '#1c1917',
        color: '#fafaf9',
      }}
    >
      <div style={{ fontSize: 40, color: '#fbbf24' }}>{siteName}</div>
      <div style={{ marginTop: 24, fontSize: 88, lineHeight: 1.1 }}>{slogan}</div>
    </div>,
    size,
  );
}
