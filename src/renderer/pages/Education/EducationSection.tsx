import CoverArt from '../../components/CoverArt'

export default function EducationSection() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <CoverArt edition="education" />
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
        textAlign: 'center',
        gap: 12
      }}>
        <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--text)' }}>Coming Soon</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 420, lineHeight: 1.6 }}>
          Minecraft Education Edition is currently under maintenance and unavailable. Coming soon.
        </div>
      </div>
    </div>
  )
}
