import { Link } from 'react-router';
import { HOST_DOWNLOAD_URL } from '@/lib/links';
import { buttonClass } from '@/ui/controls';
import { Panel } from '@/ui/layout';

const STEPS = [
  { title: 'Install Ownstream Host on your gaming PC', text: 'Download the Windows installer and run it. The app shows a six digit code.' },
  { title: 'Type the code here', text: 'Open the Devices page on this website and enter the code. The PC then belongs to your account.' },
  { title: 'Ask your first question', text: 'Open AI chat. The answer is written by a model that runs on your own PC.' },
];

/** Shown until the first PC is paired. */
export function GettingStarted() {
  return (
    <Panel title="Connect your PC in three steps">
      <ol className="mb-6 grid gap-5 md:grid-cols-3">
        {STEPS.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-teal/15 font-display font-bold text-teal">
              {i + 1}
            </span>
            <div>
              <h3 className="text-base">{step.title}</h3>
              <p className="text-muted">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <a href={HOST_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
          Download Ownstream Host
        </a>
        <Link to="/devices" className={buttonClass('secondary')}>
          I have a code
        </Link>
      </div>
    </Panel>
  );
}
