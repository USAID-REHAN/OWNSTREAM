import { Link } from 'react-router';
import { HOST_DOWNLOAD_URL } from '@/lib/links';
import { buttonClass } from '@/ui/controls';

const STEPS = [
  { title: 'Install Ownstream Host on your gaming PC', text: 'Download the Windows installer and run it. The app shows a six digit code.' },
  { title: 'Type the code here', text: 'Open the Devices page on this website and enter the code. The PC then belongs to your account.' },
  { title: 'Ask your first question', text: 'The answer is written by a model that runs on your own PC. Add your games in the app to play them here.' },
];

/** Shown until the first PC is paired. */
export function GettingStarted() {
  return (
    <section className="max-w-[38rem] space-y-7">
      <h1 className="text-[clamp(2rem,3.8vw,3.3rem)]">Connect your PC in three steps</h1>
      <ol className="pane space-y-4 p-6">
        {STEPS.map((step, i) => (
          <li key={step.title} className="flex gap-4">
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
      <div className="flex flex-wrap gap-2.5">
        <a href={HOST_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
          Download Ownstream Host
        </a>
        <Link to="/devices" className={buttonClass('secondary')}>
          I have a code
        </Link>
      </div>
    </section>
  );
}
