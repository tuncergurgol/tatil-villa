const MOTION = `
@keyframes story-hammer {
  0%, 100% { transform: rotate(-36deg); }
  42% { transform: rotate(24deg); }
}
@keyframes story-roller {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(18px); }
}
@keyframes story-brick {
  0%, 18% { opacity: 0.15; }
  36%, 100% { opacity: 1; }
}
@keyframes story-dust {
  0%, 70% { opacity: 0; transform: translateY(0) scale(0.6); }
  78% { opacity: 0.7; }
  100% { opacity: 0; transform: translateY(-10px) scale(1.2); }
}
`;

export default function StoryRepairAnimation({ label }: { label: string }) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 px-4"
      role="status"
      aria-live="polite"
    >
      <style>{MOTION}</style>
      <div className="w-full max-w-lg rounded-3xl bg-white px-5 py-5 shadow-2xl">
        <svg viewBox="0 0 460 230" className="h-auto w-full" aria-hidden="true">
          <rect x="0" y="188" width="460" height="42" fill="#e7e5e4" />
          <rect x="168" y="78" width="124" height="110" fill="#d6d3d1" />
          <rect x="176" y="154" width="36" height="16" fill="#f59e0b" style={{ animation: "story-brick 1.6s ease-in-out infinite" }} />
          <rect x="216" y="154" width="36" height="16" fill="#ea580c" style={{ animation: "story-brick 1.6s ease-in-out 0.25s infinite" }} />
          <rect x="256" y="154" width="28" height="16" fill="#f59e0b" style={{ animation: "story-brick 1.6s ease-in-out 0.45s infinite" }} />
          <rect x="190" y="134" width="36" height="16" fill="#fb923c" style={{ animation: "story-brick 1.6s ease-in-out 0.7s infinite" }} />
          <rect x="230" y="134" width="40" height="16" fill="#f59e0b" style={{ animation: "story-brick 1.6s ease-in-out 0.9s infinite" }} />

          <g>
            <rect x="78" y="132" width="28" height="46" rx="8" fill="#0f766e" />
            <rect x="74" y="176" width="12" height="22" rx="4" fill="#44403c" />
            <rect x="98" y="176" width="12" height="22" rx="4" fill="#44403c" />
            <circle cx="92" cy="112" r="16" fill="#fdba74" />
            <path d="M74 108 h36 l-4 12 h-28 z" fill="#facc15" />
            <rect x="78" y="100" width="28" height="6" rx="2" fill="#eab308" />
            <g style={{ transformOrigin: "108px 128px", animation: "story-hammer 0.7s ease-in-out infinite" }}>
              <rect x="104" y="124" width="46" height="8" rx="4" fill="#fdba74" />
              <rect x="142" y="110" width="12" height="28" rx="2" fill="#78716c" />
            </g>
            <circle cx="148" cy="168" r="7" fill="#d6d3d1" style={{ animation: "story-dust 0.7s ease-out infinite" }} />
          </g>

          <g>
            <rect x="332" y="128" width="28" height="50" rx="8" fill="#1d4ed8" />
            <rect x="328" y="176" width="12" height="22" rx="4" fill="#44403c" />
            <rect x="352" y="176" width="12" height="22" rx="4" fill="#44403c" />
            <circle cx="346" cy="108" r="16" fill="#fdba74" />
            <path d="M328 104 h36 l-4 12 h-28 z" fill="#fb923c" />
            <rect x="332" y="96" width="28" height="6" rx="2" fill="#ea580c" />
            <g style={{ transformOrigin: "324px 140px", animation: "story-roller 1.1s ease-in-out infinite" }}>
              <rect x="286" y="136" width="40" height="7" rx="3" fill="#44403c" />
              <rect x="268" y="128" width="22" height="22" rx="6" fill="#0f766e" />
            </g>
          </g>
        </svg>
        <p className="text-center text-sm font-semibold text-gray-900">{label}</p>
      </div>
    </div>
  );
}
