const PATHS = {
  back: "M10 3L5 8l5 5",
  forward: "M6 3l5 5-5 5",
  // Opens in a new tab
  external: "M4 12L12 4M5.5 4H12v6.5",
} as const

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" width={16} height={16} style={{ flex: "none" }}>
    <path
      d={PATHS[name]}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)
