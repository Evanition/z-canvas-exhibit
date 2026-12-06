import type { MetricMode, RGBA } from '@z-canvas/sdk';

export type ChamberId = 'monolith' | 'experience' | 'projects' | 'archive' | 'terminal';

export interface WaypointSpec {
  id: ChamberId;
  chamberNumber: 1 | 2 | 3 | 4 | 5;
  label: 'Monolith' | 'Experience' | 'Projects' | 'Archive' | 'Terminal';
  title: string;
  z: number;
  summary: string;
}

export const METRIC_CYCLE: readonly MetricMode[] = ['euclidean', 'hyperbolic', 'nil'];

export interface ExperienceItemSpec {
  id: string;
  shortLabel: string;
  role: string;
  org: string;
  period: string;
  location: string;
  category: 'Industry' | 'Research & Product' | 'Leadership';
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  sides: number;
  ringRadius: number;
  color: RGBA;
  hexColor: string;
  summary: string;
  highlights: string[];
  tags: string[];
}

export interface ProjectNodeSpec {
  id: string;
  portalId: 1 | 2 | 3 | 4 | 5 | 6;
  shortLabel: string;
  title: string;
  subtitle: string;
  period: string;
  category: 'ML & AI' | 'Systems' | 'Full-Stack & Data';
  kicker: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  summary: string;
  highlights: string[];
  stack: string[];
  metrics: Array<{ label: string; value: string }>;
  codeSnippet: string;
}

export interface ProjectTierSpec {
  id: string;
  name: string;
  subtitle: string;
  y: number;
  z: number;
  width: number;
  height: number;
  fillColor: RGBA;
  projects: ProjectNodeSpec[];
}

export interface ArchiveExperimentSpec {
  id: string;
  name: string;
  category: 'Compiler' | 'Systems' | 'Deep Learning' | 'Embedded' | 'IoT' | 'Data';
  detail: string;
  metricLabel: string;
  metricValue: string;
  codeSnippet: string;
}

export interface HobbyItemSpec {
  id: string;
  title: string;
  metric: string;
  tag: string;
  narrative: string;
  codeSnippet: string;
}

export interface SkillGroupSpec {
  title: string;
  items: string[];
}

export interface ArchiveEntry {
  index: number;
  code: string;
  category: string;
  title: string;
  summary: string;
  metricLabel: string;
  metricValue: string;
  codeSnippet: string;
  x: number;
  y: number;
  z: number;
  color: RGBA;
}

export interface TerminalActionSpec {
  id: 'github' | 'contact' | 'resume' | 'warp';
  label: string;
  sublabel: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  href?: string;
  summary: string;
  codeSnippet: string;
}

export const PROFILE = {
  name: 'Dewayne Barnes',
  monogram: 'DB',
  title: 'ML + Systems Engineer',
  school: 'University of Pennsylvania',
  degree: 'B.S.E. in Computer Science (May 2025)',
  location: 'Philadelphia, PA',
  emailPrimary: 'dewaynebarnes123@gmail.com',
  emailPenn: 'dewayneb@seas.upenn.edu',
  github: 'https://github.com/Evanition',
  linkedin: 'https://www.linkedin.com/in/dewayne-barnes-b081b0225/',
  resumeUrl: './Resume.pdf',
  quote: '“Reinforcement Learning is the closest thing we have to magic.”',
  quoteAuthor: 'Alejandro Ribeiro — UPenn',
  heroEditorial:
    'I am a computer science engineer from the University of Pennsylvania building at the intersection of machine learning, systems programming, and full-stack software. From integrating Web OTP into the Firebase SDK at Google and mapping medical patents with GPT-4o at Wharton’s Mack Institute, to implementing UNIX-style kernels in C and training transformer-driven autonomous agents in PyTorch, I care deeply about software that feels immediate, rigorous, and alive. Outside the terminal, I run marathons, catalogue wild birds across continents, play tournament billiards, and self-host hardware around my home network.',
  coursework: [
    'Artificial Intelligence',
    'Machine Learning',
    'Distributed Systems',
    'Embedded Systems',
    'Big Data Analytics',
    'Cloud Computing',
    'Database Systems',
    'Data Structures & Algorithms',
    'Statistics',
  ],
};

export const WAYPOINTS: readonly WaypointSpec[] = [
  {
    id: 'monolith',
    chamberNumber: 1,
    label: 'Monolith',
    title: 'Chamber 1 — Monolith · Dewayne Barnes',
    z: 0,
    summary:
      'Perspective-locked vector typography for Dewayne Barnes (ML + Systems Engineer, UPenn CS \'25) framed by the 13-sided Aperiodic Hat Monotile archway and translucent 4D raymarched tesseract over live global GPU fluid caustics.',
  },
  {
    id: 'experience',
    chamberNumber: 2,
    label: 'Experience',
    title: 'Chamber 2 — Experience Strata',
    z: -2000,
    summary:
      'Concentric chronological strata (Z = -1850 to -2240) intertwined with catoptric anamorphic optical arcs and XOR-decrypting bitpack telemetry across Google (Firebase), Wharton Mack Institute, Penn Architects, and Penn Billiards League.',
  },
  {
    id: 'projects',
    chamberNumber: 3,
    label: 'Projects',
    title: 'Chamber 3 — Projects Blueprint',
    z: -4200,
    summary:
      'Six engineering projects staged across three Z-depth architectural planes (Z = -4000, -4350, -4700) as interactive Hardware Stencil-Buffer Portals framed by a 4D 24-cell, Hopf Fibration, Clifford Torus, and Hilbert wireframes.',
  },
  {
    id: 'archive',
    chamberNumber: 4,
    label: 'Archive',
    title: 'Chamber 4 — Archive · Experiments & Field Notes',
    z: -6800,
    summary:
      '10,080-node Fibonacci helix tunnel wrapped around a 3D Lorenz Strange Attractor, indexing Dewayne’s compilers, networking systems, deep learning experiments, hardware rigs, UPenn skills/coursework, and marathon/ornithology field notes.',
  },
  {
    id: 'terminal',
    chamberNumber: 5,
    label: 'Terminal',
    title: 'Chamber 5 — Kinetic Terminal',
    z: -8800,
    summary:
      'Deep-space command deck at Z = -8800 framed by a 3D Thomas Strange Attractor with direct uplinks to GitHub, LinkedIn/Email, Resume.pdf, and instant loop warp back to Z = 0.',
  },
];

export const MONOLITH_COPY = {
  eyebrow: "UPENN CS '25 // PHILADELPHIA",
  titleLine1: 'DEWAYNE BARNES',
  titleLine2: 'ML + SYSTEMS ENGINEER',
  tagline: 'SCROLL TO DESCEND // Z-CANVAS WEBGPU',
  narrative: PROFILE.heroEditorial,
};

export const EXPERIENCES: readonly ExperienceItemSpec[] = [
  {
    id: 'mack-institute',
    shortLabel: 'MACK INSTITUTE (WHARTON)',
    role: 'Software Developer',
    org: 'Mack Institute of Innovation (Wharton / UPenn)',
    period: 'Apr 2024 – Present',
    location: 'Philadelphia, PA',
    category: 'Research & Product',
    x: -112,
    y: 58,
    z: -1850,
    width: 146,
    height: 58,
    sides: 10,
    ringRadius: 148,
    color: [0.0, 0.267, 0.8, 0.96],
    hexColor: '#0044CC',
    summary:
      'Built a cross-platform research intelligence tool helping innovators evaluate medical inventions against prior patents and academic literature.',
    highlights: [
      'Combined the GPT-4o API, semantic analysis, and medical/patent databases to surface related prior art in an interactive comparison graph and estimate commercialization costs.',
      'Engineered native distribution pipelines using Swift on macOS and Python on Windows, iterating directly with medical industry professionals.',
    ],
    tags: ['Python', 'Swift', 'GPT-4o API', 'Semantic Analysis', 'Graph UI'],
  },
  {
    id: 'google-step',
    shortLabel: 'GOOGLE LLC (FIREBASE)',
    role: 'Google STEP Intern',
    org: 'Google LLC',
    period: 'May 2023 – Aug 2023',
    location: 'Firebase Team',
    category: 'Industry',
    x: 145,
    y: 75,
    z: -1980,
    width: 188,
    height: 74,
    sides: 8,
    ringRadius: 134,
    color: [0.067, 0.067, 0.067, 0.96],
    hexColor: '#111111',
    summary:
      'Contributed production TypeScript and Node.js engineering to the Firebase SDK, streamlining authentication flows for web developers.',
    highlights: [
      'Integrated the Web OTP API into the Firebase SDK using TypeScript and Node.js.',
      'Operated inside large multi-user codebases with strict automated QA checkers, peer review, and Agile release cycles.',
    ],
    tags: ['TypeScript', 'Node.js', 'Firebase SDK', 'Web OTP API', 'QA'],
  },
  {
    id: 'penn-architects',
    shortLabel: 'PENN ARCHITECTS',
    role: 'Board Member',
    org: 'Penn Architects',
    period: 'Aug 2023 – Present',
    location: 'Philadelphia, PA',
    category: 'Leadership',
    x: -176,
    y: -88,
    z: -2110,
    width: 230,
    height: 90,
    sides: 10,
    ringRadius: 120,
    color: [0.275, 0.271, 0.259, 0.95],
    hexColor: '#464542',
    summary:
      'Leading hardware logistics and electrical component access for Philadelphia’s student maker and hackathon community.',
    highlights: [
      'Organized hardware procurement for PennApps and smaller Penn hackathons.',
      'Allocated sensors, microcontrollers, and electrical components to student project teams across UPenn.',
    ],
    tags: ['Hardware Procurement', 'PennApps', 'Arduino', 'Embedded'],
  },
  {
    id: 'penn-billiards',
    shortLabel: 'PENN BILLIARDS LEAGUE',
    role: 'President & Founder',
    org: 'Penn Billiards League',
    period: 'Dec 2021 – Present',
    location: 'Philadelphia, PA',
    category: 'Leadership',
    x: 208,
    y: -104,
    z: -2240,
    width: 272,
    height: 106,
    sides: 8,
    ringRadius: 106,
    color: [0.839, 0.184, 0.0, 0.96],
    hexColor: '#D62F00',
    summary:
      'Founded UPenn’s collegiate billiards organization from scratch, growing it to dozens of weekly players.',
    highlights: [
      'Partnered with Penn’s administration to host prize-money tournaments and weekly practice sessions.',
      'Launched a campaign to establish an inter-collegiate billiards league between UPenn and Drexel.',
    ],
    tags: ['Community Building', 'Event Operations', 'Tournaments'],
  },
];

export const PROJECT_TIERS: readonly ProjectTierSpec[] = [
  {
    id: 'tier-ml-ai',
    name: 'TIER 01 // ML & AI SYSTEMS',
    subtitle: 'Foundational Multimodal Control & Transformer Actor-Critic RL',
    y: 22,
    z: -4000,
    width: 372,
    height: 146,
    fillColor: [0.0, 0.267, 0.8, 0.08],
    projects: [
      {
        id: 'talk-to-drone',
        portalId: 1,
        shortLabel: 'TALK TO DRONE',
        title: 'Talk to Drone',
        subtitle: 'Multimodal Speech & Vision Autonomous Drone',
        period: 'Nov 2024 – Present',
        category: 'ML & AI',
        kicker: 'CHAMBER 03 // TIER 01 // ML & AI',
        x: -116,
        y: 20,
        z: -3994,
        width: 132,
        height: 52,
        color: [0.839, 0.184, 0.0, 0.96],
        summary:
          'Translating unstructured spoken commands and live camera feeds into real-time drone flight maneuvers like flips and object tracking.',
        highlights: [
          'Composed foundational speech and language models to parse natural, unstructured voice instructions into structured flight primitives.',
          'Integrated computer vision pipelines enabling autonomous navigation toward people and physical objects.',
        ],
        stack: ['Python', 'PyTorch', 'Foundational Models', 'Computer Vision'],
        metrics: [
          { label: 'Category', value: 'ML & AI' },
          { label: 'Timeline', value: 'Nov 2024 – Present' },
          { label: 'Core', value: 'Speech + CV Control' },
        ],
        codeSnippet: `// Talk to Drone — Voice Intent -> Flight Primitive Pipeline
// Stack: Python · PyTorch · Foundational Models · Computer Vision
const intent = parseSpokenCommand(audioTranscript);
const targetBox = detectObjectWithVision(frameTensor, intent.target);
dispatchFlightManeuver(intent.primitive, targetBox);`,
      },
      {
        id: 'autonomous-track',
        portalId: 2,
        shortLabel: 'AUTONOMOUS TRACK AGENT',
        title: 'Autonomous Track Agent',
        subtitle: 'Transformer & Actor-Critic RL Racer',
        period: 'Aug 2024 – Dec 2024',
        category: 'ML & AI',
        kicker: 'CHAMBER 03 // TIER 01 // ML & AI',
        x: 116,
        y: 20,
        z: -3994,
        width: 132,
        height: 52,
        color: [0.0, 0.267, 0.8, 0.96],
        summary:
          'Trained a simulated autonomous vehicle to learn optimal racing trajectories using Transformer sequence modeling and reinforcement learning.',
        highlights: [
          'Applied Transformer architectures to model vehicle state sequences and predict high-speed paths around winding tracks.',
          'Implemented Actor-Critic reinforcement learning to iteratively refine policy actions and reduce empirical trajectory loss.',
        ],
        stack: ['Python', 'PyTorch', 'Transformers', 'Actor-Critic RL'],
        metrics: [
          { label: 'Category', value: 'ML & AI' },
          { label: 'Timeline', value: 'Aug 2024 – Dec 2024' },
          { label: 'Policy', value: 'Transformer + Actor-Critic' },
        ],
        codeSnippet: `// Autonomous Track Agent — Sequence Policy + Advantage Update
// Stack: Python · PyTorch · Transformers · Actor-Critic RL
state_seq = transformer_encoder(track_telemetry[-T:])
action_dist, value_est = actor_critic(state_seq)
advantage = returns - value_est.detach()`,
      },
    ],
  },
  {
    id: 'tier-systems-cloud',
    name: 'TIER 02 // SYSTEMS & CLOUD',
    subtitle: 'Preemptive UNIX Kernel in C & Distributed Social Architecture',
    y: -16,
    z: -4350,
    width: 520,
    height: 224,
    fillColor: [0.067, 0.067, 0.067, 0.08],
    projects: [
      {
        id: 'pennos',
        portalId: 3,
        shortLabel: 'PENNOS',
        title: 'PennOS',
        subtitle: 'UNIX-Like Operating System & Shell in C',
        period: 'Oct 2023 – Dec 2023',
        category: 'Systems',
        kicker: 'CHAMBER 03 // TIER 02 // SYSTEMS',
        x: -168,
        y: -24,
        z: -4344,
        width: 168,
        height: 70,
        color: [0.067, 0.067, 0.067, 0.96],
        summary:
          'A ground-up UNIX-style operating system kernel featuring process scheduling, a custom FAT filesystem, and an interactive shell.',
        highlights: [
          'Built a preemptive round-robin process scheduler with robust system-call interfaces and signal handling.',
          'Implemented a custom File Allocation Table (FAT) filesystem alongside a bash-like shell supporting pipelines, I/O redirection, and foreground/background job control.',
        ],
        stack: ['C', 'Linux', 'POSIX', 'FAT Filesystem', 'OS Kernel'],
        metrics: [
          { label: 'Category', value: 'Systems' },
          { label: 'Timeline', value: 'Oct 2023 – Dec 2023' },
          { label: 'Kernel', value: 'Scheduler + FAT + Shell' },
        ],
        codeSnippet: `// PennOS — Preemptive Scheduler & FAT Filesystem Kernel (C / POSIX)
// Supports pipes, I/O redirection, signals, fg/bg job control
void k_schedule_tick(pcb_t *current) {
  enqueue_ready(current);
  pcb_t *next = pop_priority_round_robin();
  swapcontext(&current->ctx, &next->ctx);
}`,
      },
      {
        id: 'pennstagram',
        portalId: 4,
        shortLabel: 'PENNSTAGRAM',
        title: 'Pennstagram',
        subtitle: 'Cloud-Native Social Platform & Recommender',
        period: 'Mar 2024 – May 2024',
        category: 'Full-Stack & Data',
        kicker: 'CHAMBER 03 // TIER 02 // FULL-STACK & CLOUD',
        x: 168,
        y: -24,
        z: -4344,
        width: 168,
        height: 70,
        color: [0.275, 0.271, 0.259, 0.96],
        summary:
          'Full-stack distributed social media platform with real-time chat, media feeds, social graphs, and personalized content recommendations.',
        highlights: [
          'Architected scalable backend services on AWS EC2, S3, and DynamoDB with Express and TypeScript.',
          'Implemented a feed recommendation algorithm weighting user likes, interactions, and follower graph proximity.',
        ],
        stack: ['TypeScript', 'React', 'Node.js', 'Express', 'DynamoDB', 'AWS EC2/S3'],
        metrics: [
          { label: 'Category', value: 'Cloud & Full-Stack' },
          { label: 'Timeline', value: 'Mar 2024 – May 2024' },
          { label: 'Infra', value: 'EC2 · S3 · DynamoDB' },
        ],
        codeSnippet: `// Pennstagram — Social Graph & Feed Ranking on AWS
// Stack: TypeScript · React · Node.js · Express · DynamoDB · AWS EC2/S3
const score = w_like * likes + w_interact * affinity + w_graph * graphDecay;
await dynamo.query({ TableName: 'SocialFeed', KeyConditionExpression: 'pk = :u' });`,
      },
    ],
  },
  {
    id: 'tier-data-platforms',
    name: 'TIER 03 // DATA & PLATFORMS',
    subtitle: 'Live Sportsbook RNN Arbitrage & 1M+ Record Spatial Study',
    y: -52,
    z: -4700,
    width: 680,
    height: 316,
    fillColor: [0.839, 0.184, 0.0, 0.07],
    projects: [
      {
        id: 'risky-business',
        portalId: 5,
        shortLabel: 'RISKY BUSINESS',
        title: 'Risky Business',
        subtitle: 'Live Odds Arbitrage & RNN Outcome Predictor',
        period: 'Aug 2024 – Present',
        category: 'Full-Stack & Data',
        kicker: 'CHAMBER 03 // TIER 03 // DATA & ML',
        x: -215,
        y: -136,
        z: -4694,
        width: 240,
        height: 92,
        color: [0.839, 0.184, 0.0, 0.96],
        summary:
          'Real-time cloud-native platform scraping live sportsbooks to surface mathematical arbitrage spreads and RNN-predicted probabilities.',
        highlights: [
          'Built automated live odds ingestion pipelines comparing markets for risk-free arbitrage windows.',
          'Trained a recurrent neural network (RNN) on historical odds and match outcomes to surface statistically favorable lines.',
        ],
        stack: ['React', 'Python', 'Pandas', 'RNN', 'Firebase', 'AWS S3'],
        metrics: [
          { label: 'Category', value: 'Data & ML' },
          { label: 'Timeline', value: 'Aug 2024 – Present' },
          { label: 'Model', value: 'RNN + Arbitrage Engine' },
        ],
        codeSnippet: `// Risky Business — Implied Probability Arbitrage Check & RNN Signal
// Stack: React · Python · Pandas · RNN · Firebase · AWS S3
implied_sum = sum(1.0 / best_decimal_odd for best_decimal_odd in market)
if implied_sum < 1.0:
    emit_arbitrage_window(spread=1.0 - implied_sum, rnn_prob=model(seq))`,
      },
      {
        id: 'la-crime',
        portalId: 6,
        shortLabel: 'LA CRIME ANALYSIS',
        title: 'LA Crime Pattern Analysis',
        subtitle: '1M+ Record Demographic & Spatial Study',
        period: 'Mar 2024 – May 2024',
        category: 'Full-Stack & Data',
        kicker: 'CHAMBER 03 // TIER 03 // BIG DATA STUDY',
        x: 215,
        y: -136,
        z: -4694,
        width: 240,
        height: 92,
        color: [0.0, 0.267, 0.8, 0.96],
        summary:
          'Large-scale data mining and visualization study uncovering temporal and demographic correlations across over one million Los Angeles crime reports.',
        highlights: [
          'Cleaned, normalized, and queried 1M+ crime records across MySQL and Python analytical pipelines.',
          'Produced clear exploratory visualizations and statistical findings for live audience presentation.',
        ],
        stack: ['MySQL', 'Python', 'PyTorch', 'Matplotlib', 'Colab'],
        metrics: [
          { label: 'Scale', value: '1M+ Records' },
          { label: 'Timeline', value: 'Mar 2024 – May 2024' },
          { label: 'Stack', value: 'MySQL · Python · PyTorch' },
        ],
        codeSnippet: `// LA Crime Pattern Analysis — Normalized Spatial-Temporal Query
// Stack: MySQL · Python · PyTorch · Matplotlib · Colab
SELECT area_id, HOUR(occurred_at) AS hr, COUNT(*) AS incidents
FROM la_crime_reports_1m
GROUP BY area_id, hr ORDER BY incidents DESC;`,
      },
    ],
  },
];

export const PROJECTS: readonly ProjectNodeSpec[] = PROJECT_TIERS.flatMap(
  (tier) => tier.projects
);

export const ARCHIVE_EXPERIMENTS: readonly ArchiveExperimentSpec[] = [
  {
    id: 'exp-j-compiler',
    name: 'J Stack-Language Compiler',
    category: 'Compiler',
    detail: 'Custom compiler targeting the stack-based J language.',
    metricLabel: 'Target',
    metricValue: 'Stack IR -> ASM',
    codeSnippet: `; J Stack-Language Compiler
; Lexer -> AST -> Stack Bytecode / Assembly lowering
PUSH 4
DUP
MUL`,
  },
  {
    id: 'exp-https-kv',
    name: 'HTTPS Key-Value Store',
    category: 'Systems',
    detail: 'Networked key-value storage engine behind an HTTPS server.',
    metricLabel: 'Transport',
    metricValue: 'TLS / HTTPS REST',
    codeSnippet: `// HTTPS Key-Value Store Engine
// Concurrent request router + durable storage engine
GET /kv/:key -> 200 OK (application/octet-stream)
PUT /kv/:key -> 204 No Content`,
  },
  {
    id: 'exp-shakespeare-llm',
    name: 'Shakespeare LLM & Diffusion',
    category: 'Deep Learning',
    detail: 'Corpus-trained text generator plus custom diffusion & CNN digit models.',
    metricLabel: 'Architectures',
    metricValue: 'Transformer + DDPM + CNN',
    codeSnippet: `# Shakespeare LLM & Custom Diffusion Models (PyTorch)
logits = decoder_lm(token_ids)
x_prev = denoise_step(x_t, t, eps_theta(x_t, t))`,
  },
  {
    id: 'exp-voice-arduino',
    name: 'Voice-Gated Arduino Box',
    category: 'Embedded',
    detail: '3D-printed dual-Arduino UNO acoustic password lock & alarm.',
    metricLabel: 'Hardware',
    metricValue: 'Dual Arduino UNO',
    codeSnippet: `// Dual-Arduino UNO Acoustic Password Lock
if (matchAcousticPassphrase(micWindow)) {
  servoUnlock();
} else {
  triggerPiezoAlarm();
}`,
  },
  {
    id: 'exp-lorawan-iot',
    name: 'LoRaWAN IoT Monitor',
    category: 'IoT',
    detail: 'End-to-end LoRa client & gateway telemetry simulation.',
    metricLabel: 'Protocol',
    metricValue: 'LoRaWAN Client/GW',
    codeSnippet: `// LoRaWAN Client & Gateway Telemetry Simulation
frame = encodeLoRaPacket(devAddr, payload, spreadingFactor=7);
gateway.forwardToNetworkServer(frame);`,
  },
  {
    id: 'exp-penn-courses',
    name: 'Penn Course Graph Scraper',
    category: 'Data',
    detail: 'Prerequisite crawler recommending optimal course sequences.',
    metricLabel: 'Graph',
    metricValue: 'DAG Topological Plan',
    codeSnippet: `# UPenn Prerequisite DAG Scraper & Planner
order = topological_sort(prereq_dag, completed=taken_courses)
recommend_semester(order, max_cu=5.5)`,
  },
];

export const HOBBIES: readonly HobbyItemSpec[] = [
  {
    id: 'marathon',
    title: 'Distance Running',
    metric: '26.2 mi · Philly 2024',
    tag: '13× 5K · 1× 10K · 1× Marathon',
    narrative:
      'I started running in high school on the track team before COVID hit and never stopped pushing the distance. Since then I have logged thirteen 5Ks, a 10K, and crossed the finish line at the 2024 Philadelphia Marathon. Long training blocks share a lot with debugging distributed systems: steady pacing, honest telemetry, and trusting the compounding miles.',
    codeSnippet: `// Field Note: Endurance Telemetry
// 13x 5K · 1x 10K · 1x Marathon (26.2 mi · Philly 2024)
"Steady pacing, honest telemetry, and trusting the compounding miles."`,
  },
  {
    id: 'birds',
    title: 'Bird Watching',
    metric: '87 Species · 4 Countries',
    tag: 'Field Ornithology',
    narrative:
      'A pair of binoculars gifted one Christmas turned into a full-blown obsession—I have now catalogued 87 bird species across 4 countries and recruited several friends into early-morning field walks. Spotting subtle wing-bar markings in canopy light scratches the same pattern-recognition itch as computer vision.',
    codeSnippet: `// Field Note: Avian Life List
// 87 Species · 4 Countries · Canopy Pattern Recognition
"Spotting subtle wing-bar markings scratches the same itch as CV."`,
  },
  {
    id: 'chess',
    title: 'Chess & Teaching',
    metric: '~1400 Elo · Since Age 7',
    tag: 'Club Founder & Math Tutor',
    narrative:
      'I have played chess since I was seven years old, hovering around 1400 Elo purely for the love of tactical puzzles and endgame calculation. Back in high school I started our chess club and taught elementary students the fundamentals—alongside independent tutoring in mathematics from Algebra through Calculus.',
    codeSnippet: `// Field Note: Endgame Search & Pedagogy
// ~1400 Elo · High School Club Founder · Math Tutor (Algebra -> Calc)`,
  },
  {
    id: 'server',
    title: 'Home Server & Animation',
    metric: 'Self-Hosted CDN · Maya 3D',
    tag: 'Hardware, Arduinos & Art',
    narrative:
      'At home I maintain my own Linux server as a personal CDN, Minecraft host, and automation hub wired to Arduino sensors tracking local weather and network traffic. On the creative side, I have spent years experimenting with hand-drawn animation, stop-motion, and 3D rigging in Autodesk Maya.',
    codeSnippet: `// Field Note: Self-Hosted Infra & Creative 3D
// Linux Personal CDN · Arduino Weather/Net Sensors · Autodesk Maya Rigging`,
  },
];

export const SKILL_GROUPS: readonly SkillGroupSpec[] = [
  {
    title: 'Languages',
    items: ['Python', 'TypeScript', 'JavaScript', 'C', 'C++', 'Java', 'Swift', 'R', 'SQL'],
  },
  {
    title: 'Machine Learning & Data',
    items: [
      'PyTorch',
      'Transformers',
      'Actor-Critic RL',
      'LLMs & Diffusion',
      'CNNs & RNNs',
      'Pandas',
      'NumPy',
      'Scikit-Learn',
      'Apache Spark',
      'Matplotlib',
    ],
  },
  {
    title: 'Web, Cloud & Systems',
    items: [
      'React',
      'Vue 3',
      'Node.js & Express',
      'AWS (EC2, S3)',
      'DynamoDB',
      'Neo4j',
      'Firebase & GCP',
      'Azure',
      'Docker & Linux',
      'Git & CI/CD',
    ],
  },
];

export const TERMINAL_ACTIONS: readonly TerminalActionSpec[] = [
  {
    id: 'github',
    label: 'GITHUB',
    sublabel: '@EVANITION',
    x: -105,
    y: 32,
    z: -8800,
    width: 184,
    height: 58,
    color: [0.067, 0.067, 0.067, 0.96],
    href: PROFILE.github,
    summary:
      'Open Dewayne Barnes’s GitHub (@Evanition) for compilers, OS kernels, ML/RL implementations, and WebGPU/WASM engineering repositories.',
    codeSnippet: `git clone https://github.com/Evanition/z-canvas-exhibit.git`,
  },
  {
    id: 'contact',
    label: 'LINKEDIN + EMAIL',
    sublabel: 'PHILADELPHIA · UPENN',
    x: 105,
    y: 32,
    z: -8800,
    width: 184,
    height: 58,
    color: [0.0, 0.267, 0.8, 0.96],
    href: PROFILE.linkedin,
    summary: `Connect with Dewayne Barnes on LinkedIn or reach out via email: ${PROFILE.emailPrimary} / ${PROFILE.emailPenn}.`,
    codeSnippet: `LinkedIn: ${PROFILE.linkedin}
Email:    ${PROFILE.emailPrimary}
UPenn:    ${PROFILE.emailPenn}`,
  },
  {
    id: 'resume',
    label: 'RESUME PDF',
    sublabel: "B.S.E. CS '25 // UPENN",
    x: -105,
    y: -48,
    z: -8800,
    width: 184,
    height: 58,
    color: [0.275, 0.271, 0.259, 0.96],
    href: PROFILE.resumeUrl,
    summary:
      'Open Dewayne Barnes’s PDF resume covering Google (Firebase STEP), Wharton Mack Institute, UPenn Systems/ML projects, and leadership.',
    codeSnippet: `// ${PROFILE.name} — ${PROFILE.degree}
// ${PROFILE.school} · ${PROFILE.location}
// Artifact: ${PROFILE.resumeUrl}`,
  },
  {
    id: 'warp',
    label: 'WARP TO SURFACE',
    sublabel: '[ Z : 0 // CYCLE +1 ]',
    x: 105,
    y: -48,
    z: -8800,
    width: 184,
    height: 58,
    color: [0.839, 0.184, 0.0, 0.98],
    summary:
      'Increment spatial cycle counter (CYCLE 01 -> 02), emit a Sonar Ping pulse, and warp smoothly back to the Monolith at Z = 0.',
    codeSnippet: `canvas.triggerPulse();
canvas.flyTo({ x: 0, y: 0, z: 0 }, { duration: 1400 });`,
  },
];

export const ARCHIVE_COUNT = 10_080;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function getArchiveEntry(index: number): ArchiveEntry {
  const safeIndex = ((index % ARCHIVE_COUNT) + ARCHIVE_COUNT) % ARCHIVE_COUNT;
  const t = safeIndex / (ARCHIVE_COUNT - 1);
  const z = -6000 - t * 1800;
  const theta = safeIndex * GOLDEN_ANGLE;
  const radius = 262.5 + 77.5 * Math.sin(t * Math.PI * 8 + (safeIndex % 11) * 0.27);
  const x = Math.cos(theta) * radius;
  const y = Math.sin(theta) * radius * 0.72;

  let color: RGBA;
  if (safeIndex % 48 === 0) {
    color = [1.0, 0.231, 0.0, 0.78];
  } else if (safeIndex % 120 === 24) {
    color = [0.0, 0.267, 0.8, 0.76];
  } else {
    color = [0.067 + 0.21 * t, 0.067 + 0.205 * t, 0.067 + 0.195 * t, 0.72 + 0.05 * t];
  }

  const slot = safeIndex % 12;
  const code = `DB-${String(safeIndex + 1).padStart(5, '0')}`;

  if (slot < 6) {
    const exp = ARCHIVE_EXPERIMENTS[slot]!;
    return {
      index: safeIndex,
      code,
      category: `EXPERIMENT // ${exp.category.toUpperCase()}`,
      title: exp.name,
      summary: `${exp.detail} Indexed at helical coordinate (${x.toFixed(0)}, ${y.toFixed(0)}, ${z.toFixed(0)}) inside Chamber 4.`,
      metricLabel: exp.metricLabel,
      metricValue: exp.metricValue,
      codeSnippet: exp.codeSnippet,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      z: Number(z.toFixed(1)),
      color,
    };
  }

  if (slot < 10) {
    const hobby = HOBBIES[slot - 6]!;
    return {
      index: safeIndex,
      code,
      category: `FIELD NOTE // ${hobby.tag.toUpperCase()}`,
      title: hobby.title,
      summary: hobby.narrative,
      metricLabel: 'Telemetry',
      metricValue: hobby.metric,
      codeSnippet: hobby.codeSnippet,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      z: Number(z.toFixed(1)),
      color,
    };
  }

  if (slot === 10) {
    const groupIdx = Math.floor(safeIndex / 12) % SKILL_GROUPS.length;
    const group = SKILL_GROUPS[groupIdx]!;
    return {
      index: safeIndex,
      code,
      category: 'SKILLS // ENGINEERING STACK',
      title: group.title,
      summary: `${PROFILE.name}'s core ${group.title.toLowerCase()} stack applied across production Google Firebase work, Wharton research, and Penn systems/ML projects.`,
      metricLabel: 'Capabilities',
      metricValue: `${group.items.length} Technologies`,
      codeSnippet: `// ${group.title}\n[${group.items.map((item) => `'${item}'`).join(', ')}]`,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      z: Number(z.toFixed(1)),
      color,
    };
  }

  const courseIdx = Math.floor(safeIndex / 12) % PROFILE.coursework.length;
  const course = PROFILE.coursework[courseIdx]!;
  return {
    index: safeIndex,
    code,
    category: 'UPENN // B.S.E. CS COURSEWORK',
    title: course,
    summary: `Core ${PROFILE.school} (${PROFILE.degree}) coursework grounding Dewayne’s systems, distributed infrastructure, and machine learning work.`,
    metricLabel: 'Institution',
    metricValue: "UPenn SEAS '25",
    codeSnippet: `// ${PROFILE.school} — ${PROFILE.degree}\nCourse: ${course}\nQuote: ${PROFILE.quote} (${PROFILE.quoteAuthor})`,
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    z: Number(z.toFixed(1)),
    color,
  };
}

export const ARCHIVE_HIGHLIGHTS: readonly ArchiveEntry[] = [
  getArchiveEntry(0), // J Stack-Language Compiler
  getArchiveEntry(1), // HTTPS Key-Value Store
  getArchiveEntry(2), // Shakespeare LLM & Diffusion
  getArchiveEntry(3), // Voice-Gated Arduino Box
  getArchiveEntry(4), // LoRaWAN IoT Monitor
  getArchiveEntry(5), // Penn Course Graph Scraper
  getArchiveEntry(6), // Distance Running
  getArchiveEntry(7), // Bird Watching
  getArchiveEntry(8), // Chess & Teaching
  getArchiveEntry(9), // Home Server & Animation
];

export function estimateBitpackWidth(
  text: string,
  fontSize: number,
  letterSpacing = 0.05
): number {
  if (text.length === 0) return 0;
  const step = (0.88 + letterSpacing) * fontSize;
  return (text.length - 1) * step + 0.8333 * fontSize;
}

export function estimateAnamorphicWidth(
  text: string,
  fontSize: number,
  letterSpacing = 0.04
): number {
  const glyphAdvance = fontSize * (0.72 + letterSpacing);
  return Math.max(glyphAdvance, text.length * glyphAdvance - fontSize * letterSpacing);
}
