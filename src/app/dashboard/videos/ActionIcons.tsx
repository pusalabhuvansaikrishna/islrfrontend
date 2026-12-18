// Small icons that tell the two submit actions apart at a glance:
//   AnnotateIcon  - pencil, "Submit for annotation" (teal, outlined button)
//   ValidateIcon  - shield with a tick, "Submit for validation" (violet, filled button)
// Decorative only (aria-hidden): the button text says what it does.

const common = {
  width: "1em",
  height: "1em",
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: false,
  style: { flexShrink: 0 },
};

export function AnnotateIcon() {
  return (
    <svg {...common}>
      <path d="M10.8 2.2l3 3L5.6 13.4 2 14l.6-3.6z" />
      <path d="M9.4 3.6l3 3" />
    </svg>
  );
}

export function ValidateIcon() {
  return (
    <svg {...common}>
      <path d="M8 1.6l5.2 2v4c0 3.2-2.2 5.6-5.2 6.8C5 13.2 2.8 10.8 2.8 7.6v-4z" />
      <path d="M5.6 8.1l1.7 1.7 3.2-3.4" />
    </svg>
  );
}
