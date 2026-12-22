import { ImageResponse } from 'next/og';
import { siteName, slogan } from '@/lib/site';

export const alt = `${siteName} — ${slogan}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const line = (width: number, color: string) => (
  <div style={{ width, height: 22, borderRadius: 11, background: color }} />
);

/** The picture that chats and social networks show next to a link. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 80,
        background: '#0b0b12',
        color: '#f4f4f9',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', width: 620 }}>
        <div style={{ fontSize: 40, color: '#b0a9ff' }}>{siteName}</div>
        <div style={{ marginTop: 24, fontSize: 84, lineHeight: 1.1 }}>{slogan}</div>
      </div>
      <div
        style={{
          width: 360,
          height: 360,
          borderRadius: 180,
          background: '#5143e6',
          border: '10px solid #b0a9ff',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 34,
        }}
      >
        {line(190, '#8f86f2')}
        {line(240, '#ffe27a')}
        {line(150, '#8f86f2')}
      </div>
    </div>,
    size,
  );
}
