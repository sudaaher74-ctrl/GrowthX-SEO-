export function Brand() {
  return (
    <span className="inline-flex items-center gap-2 text-[23px] font-extrabold tracking-[-0.05em]">
      <svg width="31" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path
          fill="var(--accent, var(--color-primary-600))"
          d="M2 3h17a10 10 0 0 1 3 19.5L30 30H19L8 18l3-3h8a2.5 2.5 0 1 0 0-5H2z"
        />
        <path fill="var(--color-success-500)" d="M2 14h7v16H2z" />
      </svg>
      Reigel
    </span>
  );
}
