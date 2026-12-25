import { Link } from 'react-router';
import { HOST_DOWNLOAD_URL } from '@/lib/links';
import { buttonClass } from '@/ui/controls';

const STEPS = [
  { title: 'Install Ownstream Host', text: 'Run the installer on your Windows PC. Open the app to get a six-digit code.' },
  { title: 'Pair your PC', text: 'Enter the code on the Devices page to connect your PC to your account.' },
  { title: 'Start using your PC', text: 'Ask your local AI or play a game you added in Ownstream Host.' },
];

/** Shown until the first PC is paired. */
export function GettingStarted() {
  return (
    <section className="max-w-[54rem] space-y-4">
      <h1 className="text-[clamp(1.85rem,3.4vw,3.1rem)]">Connect your PC in three steps</h1>
      <div className="flex flex-wrap gap-2.5">
        <a href={HOST_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
          Download Ownstream Host
        </a>
        <Link to="/devices" className={buttonClass('secondary')}>
          I have a code
        </Link>
      </div>
      <ol className="pane grid gap-3 p-4 md:grid-cols-3 md:gap-5 md:p-6">
        {STEPS.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span aria-hidden="true" className="w-7 shrink-0 text-[1.7rem] leading-none font-[560] text-acc [font-stretch:112%]">
              {i + 1}
            </span>
            <div>
              <h2 className="text-[1.1rem]">{step.title}</h2>
              <p className="text-[#c3cad8]">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
