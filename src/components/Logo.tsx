export function Logo({ className = '' }: { className?: string }) {
  return (
    <svg
      width="64"
      height="44"
      viewBox="0 0 64 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <circle cx="24" cy="22" r="16" stroke="#F5F2EC" strokeWidth="2" />
      <circle cx="40" cy="22" r="16" stroke="#E8A33D" strokeWidth="2" />
      <path d="M30 16.5L38 22L30 27.5V16.5Z" fill="#E8A33D" />
    </svg>
  )
}
