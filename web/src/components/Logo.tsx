/** ModelForge-Logo „Layer cube“: isometrischer Block, blaue Oberseite, Seiten als Druckschichten. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" className="logo-mark">
      <polygon points="16,3 27,9.5 16,16 5,9.5" fill="var(--accent)" />
      <polygon points="5,10.9 16,17.4 16,20.8 5,14.3" fill="#cfccc5" />
      <polygon points="16,17.4 27,10.9 27,14.3 16,20.8" fill="#8a877f" />
      <polygon points="5,15.5 16,22 16,25.4 5,18.9" fill="#cfccc5" />
      <polygon points="16,22 27,15.5 27,18.9 16,25.4" fill="#8a877f" />
      <polygon points="5,20.1 16,26.6 16,29 5,22.5" fill="#cfccc5" />
      <polygon points="16,26.6 27,20.1 27,22.5 16,29" fill="#8a877f" />
    </svg>
  );
}

/** Bildmarke mit Schriftzug „Model“ (fett) + „Forge“ (leicht, gedämpft). */
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word">
        Model<span>Forge</span>
      </span>
    </span>
  );
}
