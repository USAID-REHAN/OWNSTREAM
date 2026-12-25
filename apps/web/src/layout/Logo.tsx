import logo from '../../../host/assets/logo.png';

export function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-[1.1rem] font-[650] tracking-[-0.02em] [font-stretch:112%]">
      <img src={logo} width={28} height={28} alt="" className="shrink-0" />
      Ownstream
    </span>
  );
}
