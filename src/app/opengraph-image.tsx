import { ImageResponse } from 'next/og';

// Social preview card (plan P8-21). Generated at build time from the Zone 1
// palette so it stays in step with the landing page rather than being a
// separately-maintained binary.
export const alt = 'ASCEND — College notices into action';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #0A0A1A 0%, #16103a 55%, #0A0A1A 100%)',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -180,
            left: -120,
            width: 520,
            height: 520,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(108,99,255,0.45) 0%, rgba(108,99,255,0) 70%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: -200,
            right: -140,
            width: 560,
            height: 560,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(0,212,255,0.35) 0%, rgba(0,212,255,0) 70%)',
          }}
        />

        <div
          style={{
            display: 'flex',
            fontSize: 124,
            fontWeight: 800,
            letterSpacing: -4,
            background: 'linear-gradient(90deg, #6C63FF 0%, #00D4FF 100%)',
            backgroundClip: 'text',
            color: 'transparent',
          }}
        >
          ASCEND
        </div>

        <div
          style={{
            display: 'flex',
            marginTop: 12,
            fontSize: 40,
            fontWeight: 600,
            color: '#FFFFFF',
          }}
        >
          College notices into action.
        </div>

        <div
          style={{
            display: 'flex',
            marginTop: 20,
            maxWidth: 820,
            textAlign: 'center',
            fontSize: 26,
            lineHeight: 1.4,
            color: '#94A3B8',
          }}
        >
          Upload a circular — get its deadlines, documents and fees as tasks planned around your
          timetable, with reminders, a checklist and an honest AI coach.
        </div>
      </div>
    ),
    size,
  );
}
