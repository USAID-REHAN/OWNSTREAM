export function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-[1.1rem] font-[650] tracking-[-0.02em] [font-stretch:112%]">
      <svg width="27" height="27" viewBox="0 0 27 27" aria-hidden="true" fill="none" strokeWidth="4">
        <circle cx="13.5" cy="13.5" r="10.5" stroke="#fff" />
        <circle cx="13.5" cy="13.5" r="10.5" stroke="var(--acc)" strokeDasharray="17 49" strokeDashoffset="8" />
      </svg>
      Ownstream
    </span>
  );
}
