export function CapelliLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="1" y="1" width="38" height="38" rx="10" fill="#0B0B0D" stroke="#C5A059" strokeWidth="1.25" />
      <path
        d="M25.5 13.2C23.9 11.8 21.8 11 19.5 11C14.8 11 11 14.9 11 19.8C11 24.7 14.8 28.6 19.5 28.6C21.9 28.6 24.1 27.6 25.7 26"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M21.5 14.5C24.5 16.5 27.2 19.6 28.5 24.5"
        stroke="#C5A059"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="26.5" cy="12.5" r="1.4" fill="#C5A059" />
    </svg>
  );
}
