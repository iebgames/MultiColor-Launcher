import type { EditionType } from '../../shared/types'

import javaCover from '../../../assets/covers/java.jpg'
import bedrockCover from '../../../assets/covers/bedrock.jpg'
import previewCover from '../../../assets/covers/preview.jpg'
import educationCover from '../../../assets/covers/education.jpg'

const COVER_URLS: Record<EditionType, string> = {
  java:      javaCover,
  bedrock:   bedrockCover,
  preview:   previewCover,
  education: educationCover
}

const LABELS: Record<EditionType, string> = {
  java:      'Java Edition',
  bedrock:   'Bedrock Edition',
  preview:   'Bedrock Preview',
  education: 'Education Edition'
}

export default function CoverArt({ edition }: { edition: EditionType }) {
  return (
    <div style={{ position: 'relative', height: 160, flexShrink: 0, overflow: 'hidden' }}>
      <img
        src={COVER_URLS[edition]}
        alt={LABELS[edition]}
        style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center', display: 'block' }}
        onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
      />
      {/* Gradient overlay for text readability */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'linear-gradient(to bottom, rgba(0,0,0,0.1) 0%, rgba(0,0,0,0.65) 100%)'
      }} />
      <div style={{ position: 'absolute', bottom: 16, left: 20 }}>
        <h1 className="mc-font" style={{ fontSize: 20, color: '#fff', textShadow: '0 2px 8px rgba(0,0,0,0.8)' }}>
          {LABELS[edition]}
        </h1>
      </div>
    </div>
  )
}
