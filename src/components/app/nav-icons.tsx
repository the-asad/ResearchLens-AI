/*
 * The five workspace icons. Each one acts out what its page does, once, on hover or when it is the current
 * page (workspace.css). They are transitions, so moving quickly down the list never queues anything.
 */
const Svg = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" className={`ni ni-${name}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);

/** Loose sheets settle into a desk. */
export const DashboardIcon = () => (
  <Svg name="dash">
    <rect className="a" x="3.500" y="4" width="8" height="9" rx="1.500" />
    <rect className="b" x="14" y="4" width="6.500" height="5.500" rx="1.500" />
    <rect className="c" x="14" y="12" width="6.500" height="8" rx="1.500" />
    <rect className="d" x="3.500" y="15.500" width="8" height="4.500" rx="1.500" />
  </Svg>
);

/** Two papers rise out of the folder. */
export const ProjectsIcon = () => (
  <Svg name="proj">
    <path className="p2" d="M8.500 10V5.500h9V10" />
    <path className="p1" d="M6.500 10V7.500h9V10" />
    <path className="front" d="M3.500 10h17l-1 8.500a1.500 1.500 0 0 1-1.500 1.500H6a1.500 1.500 0 0 1-1.500-1.500z" />
  </Svg>
);

/** Lines of text become separate, marked passages. */
export const DocumentsIcon = () => (
  <Svg name="docs">
    <path d="M6 3.500h8.500L18.500 7.500v13H6z" />
    <path className="l1" d="M9 9h6" />
    <path className="l2 mark" d="M9 12.500h6" />
    <path className="l3" d="M9 16h6" />
  </Svg>
);

/** A question finds its evidence. */
export const ChatIcon = () => (
  <Svg name="chat">
    <path d="M4 4.500h11.500V13H9l-3 2.700V13H4z" />
    <path className="link" pathLength="1" d="M12 13v3.500a2 2 0 0 0 2 2h2.300" />
    <circle className="dot" cx="18.500" cy="18.500" r="2" />
  </Svg>
);

/** Two signals meet in one verdict. */
export const VerifyIcon = () => (
  <Svg name="verify">
    <path className="in1" pathLength="1" d="M3.500 5.500h3.200c2.300 0 2.600 4 4.300 5.300" />
    <path className="in2" pathLength="1" d="M3.500 18.500h3.200c2.300 0 2.600-4 4.300-5.300" />
    <circle cx="15.500" cy="12" r="5" />
    <path className="tick" pathLength="1" d="m13.300 12.100 1.600 1.600 2.900-3.200" />
  </Svg>
);
