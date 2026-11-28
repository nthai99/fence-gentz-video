export default function Logo({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="rgba(255,255,255,0.12)" />
      <g fill="#d9a066">
        <path d="M12 22l5-6 5 6v30H12z" />
        <path d="M27 22l5-6 5 6v30H27z" />
        <path d="M42 22l5-6 5 6v30H42z" />
      </g>
      <rect x="8" y="28" width="48" height="5" fill="#a8703f" />
      <rect x="8" y="41" width="48" height="5" fill="#a8703f" />
    </svg>
  );
}
