interface GroupArtworkProps {
  group: 'mixes' | 'insulation' | 'tools';
}

export function StroymagLogoMark({ className = 'w-11 h-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 48" fill="none" className={className} aria-hidden="true">
      <path d="M4 22L32 5L60 22" stroke="#CE3804" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 21V42H51V21" stroke="#CE3804" strokeWidth="3.2" strokeLinejoin="round" />
      <rect x="20" y="25" width="24" height="17" rx="2" fill="#EBD142" />
      <text
        x="32"
        y="37.5"
        textAnchor="middle"
        fill="#1D222B"
        fontSize="11.5"
        fontWeight="800"
        fontFamily="Plus Jakarta Sans, sans-serif"
      >
        41
      </text>
    </svg>
  );
}

export function GroupArtwork({ group }: GroupArtworkProps) {
  if (group === 'mixes') {
    return (
      <svg viewBox="0 0 280 120" fill="none" className="w-full h-28" aria-hidden="true">
        {/* Left Blue/White Plaster Bag */}
        <rect x="26" y="16" width="66" height="92" rx="6" fill="#0B75C9" />
        <rect x="33" y="26" width="52" height="22" rx="3" fill="#FFFFFF" />
        <rect x="33" y="54" width="52" height="8" rx="2" fill="#EBD142" />
        <rect x="33" y="68" width="38" height="6" rx="2" fill="#93C5FD" />
        <text x="59" y="41" textAnchor="middle" fill="#0B75C9" fontSize="9.5" fontWeight="800">
          СМЕСЬ
        </text>
        <text x="59" y="96" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700">
          30 КГ
        </text>

        {/* Center White/Red Tile Adhesive Bag */}
        <rect x="107" y="10" width="68" height="98" rx="6" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.5" />
        <rect x="113" y="18" width="56" height="18" rx="2" fill="#1E293B" />
        <rect x="115" y="42" width="16" height="52" rx="2" fill="#EBD142" />
        <rect x="136" y="46" width="30" height="8" rx="2" fill="#CE3804" />
        <rect x="136" y="60" width="26" height="6" rx="2" fill="#CBD5E1" />
        <text x="141" y="30" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="800">
          КЛЕЙ
        </text>

        {/* Right Bucket / Grout Container */}
        <path d="M194 34H250L244 104C244 106.5 241.5 108 238 108H206C202.5 108 200 106.5 200 104L194 34Z" fill="#CE3804" />
        <rect x="190" y="26" width="64" height="10" rx="3" fill="#EBD142" />
        <rect x="202" y="48" width="40" height="28" rx="3" fill="#FFFFFF" />
        <text x="222" y="66" textAnchor="middle" fill="#1D222B" fontSize="8" fontWeight="800">
          ЗАТИРКА
        </text>
      </svg>
    );
  }

  if (group === 'insulation') {
    return (
      <svg viewBox="0 0 280 120" fill="none" className="w-full h-28" aria-hidden="true">
        {/* XPS Foam Board */}
        <polygon points="22,82 92,62 114,88 44,108" fill="#FB923C" stroke="#EA580C" strokeWidth="1.5" />
        <polygon points="22,74 92,54 114,80 44,100" fill="#FDBA74" stroke="#EA580C" strokeWidth="1.5" />

        {/* Acoustic / Thermal Wool Slab */}
        <rect x="94" y="20" width="76" height="52" rx="4" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1.5" />
        <line x1="104" y1="34" x2="160" y2="34" stroke="#CA8A04" strokeWidth="2" strokeDasharray="4 4" />
        <line x1="104" y1="46" x2="160" y2="46" stroke="#CA8A04" strokeWidth="2" strokeDasharray="4 4" />
        <line x1="104" y1="58" x2="160" y2="58" stroke="#CA8A04" strokeWidth="2" strokeDasharray="4 4" />

        {/* Metal Profile / Beacon */}
        <polygon points="178,18 248,32 248,46 178,32" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.5" />
        <polygon points="178,32 248,46 236,54 166,40" fill="#94A3B8" stroke="#64748B" strokeWidth="1.5" />

        {/* Waterproofing Roll */}
        <ellipse cx="212" cy="92" rx="38" ry="16" fill="#334155" />
        <rect x="174" y="66" width="76" height="26" fill="#475569" />
        <ellipse cx="212" cy="66" rx="38" ry="14" fill="#64748B" />
        <ellipse cx="212" cy="66" rx="14" ry="5" fill="#1E293B" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 280 120" fill="none" className="w-full h-28" aria-hidden="true">
      {/* Paint Roller */}
      <rect x="30" y="20" width="68" height="24" rx="5" fill="#EBD142" stroke="#B45309" strokeWidth="1.5" />
      <path d="M98 32H112V62L84 74V104" stroke="#475569" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="78" y="88" width="12" height="24" rx="4" fill="#CE3804" />

      {/* Putty Trowel */}
      <polygon points="134,20 186,20 176,56 144,56" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.5" />
      <rect x="155" y="56" width="10" height="18" fill="#475569" />
      <rect x="152" y="74" width="16" height="32" rx="5" fill="#1D222B" />

      {/* Fastening Tool / Garden Spade Accent */}
      <rect x="206" y="24" width="44" height="28" rx="4" fill="#CE3804" />
      <rect x="216" y="52" width="12" height="30" rx="2" fill="#334155" />
      <rect x="198" y="34" width="14" height="10" rx="2" fill="#EBD142" />
      <path d="M228 82H252V96H216V82H228Z" fill="#1D222B" />
    </svg>
  );
}

interface CartVisualGraphicProps {
  count: number;
  className?: string;
}

export function CartVisualGraphic({
  count,
  className = 'w-20 h-16',
}: CartVisualGraphicProps) {
  return (
    <svg viewBox="0 0 112 88" fill="none" className={className} aria-hidden="true">
      {/* Cart Body */}
      <path
        d="M12 18H24L33 58H82L91 27H28"
        stroke="#1D222B"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28 27H91L82 58H33L28 27Z"
        fill={count > 0 ? '#FEF3C7' : '#F3F4F6'}
      />
      {/* Stacked Material Boxes inside Cart when items > 0 */}
      {count > 0 && (
        <>
          <rect x="38" y="31" width="18" height="20" rx="2.5" fill="#CE3804" />
          <rect x="59" y="34" width="18" height="17" rx="2.5" fill="#EBD142" />
        </>
      )}
      {/* Wheels */}
      <circle cx="40" cy="70" r="6" fill="#1D222B" />
      <circle cx="75" cy="70" r="6" fill="#1D222B" />

      {/* Live Counter Badge */}
      <circle cx="88" cy="20" r="14" fill="#CE3804" stroke="#FFFFFF" strokeWidth="2.5" />
      <text
        x="88"
        y="24.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="12"
        fontWeight="800"
        fontFamily="JetBrains Mono, monospace"
      >
        {count > 99 ? '99+' : count}
      </text>

      {/* Mini App Active Indicator Dot */}
      {count > 0 && (
        <circle cx="18" cy="68" r="5" fill="#EBD142" stroke="#1D222B" strokeWidth="1.5" />
      )}
    </svg>
  );
}
