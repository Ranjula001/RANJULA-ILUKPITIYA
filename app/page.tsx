import AgeTicker from "./components/journey/AgeTicker";
import Journey, { type Stage } from "./components/journey/Journey";
import "./home.css";

/* ── content ─────────────────────────────────────────────
   Everything on the page lives here, so updating the site
   means editing data, not markup. Keep it in line with the CV. */

const DOB = "2000-10-13";
const EMAIL = "ranjulailukpitiya@gmail.com";
const CV_URL = "/Ranjula_Ilukpitiya_CV.pdf";

const links = [
  { label: "LinkedIn", href: "https://www.linkedin.com/in/ranjula-ilukpitiya-777win999" },
  { label: "GitHub", href: "https://github.com/Ranjula001" },
  { label: "Instagram", href: "https://instagram.com/ranjula_ilukpitiya" },
  { label: "CV (PDF)", href: CV_URL },
];

type Project = {
  name: string;
  kind: string;
  summary: string;
  stack: string[];
  image: string;
  mode: "screen" | "silhouette";
  live?: string;
  code?: string;
};

const projects: Project[] = [
  {
    name: "BIMBARA Holiday Home",
    kind: "Management dashboard · Family business",
    summary:
      "Replaced handwritten booking records for a holiday home in Anuradhapura with a live dashboard: secure login, bookings, guests and payments, charts and rule-based business insights, built for phone and tablet.",
    stack: ["Next.js", "Supabase", "Netlify"],
    image: "/assets/BBimbara holiday home.png",
    mode: "screen",
    live: "https://bimbaradashboardprod.netlify.app",
    code: "https://github.com/Ranjula001/Dashboard-Bimbara-Holiday-Home",
  },
  {
    name: "SERENGO Tours",
    kind: "Travel agency website",
    summary:
      "An interactive, boarding-pass-inspired site for a Colombo travel company: draggable elements, video backgrounds, package, stay and add-on sections, a travel blog and WhatsApp enquiries.",
    stack: ["Next.js", "TypeScript", "Cloudinary", "Vercel"],
    image: "/assets/Serengo.png",
    mode: "screen",
    live: "https://serengo-tours.vercel.app/",
    code: "https://github.com/Ranjula001/SERENGO",
  },
  {
    name: "Prime Sentinel",
    kind: "Client website · Redesign",
    summary:
      "A full redesign for a California insurance brokerage: new UX/UI, product pages, quote and consultation lead capture, and a rule-based chat assistant, rebuilt from scratch.",
    stack: ["Next.js", "TypeScript", "Tailwind CSS", "Vercel"],
    image: "/assets/PrimeSentinel.png",
    mode: "screen",
    live: "https://prime-sentinel.vercel.app/",
    code: "https://github.com/Ranjula001/Prime-Sentinel",
  },
  {
    name: "Aba Ceylon Tours",
    kind: "Client website · via M99 Labs",
    summary:
      "UI/UX and front end for a Sri Lankan tour company, connected to Supabase: custom trip planning, 1–15 day packages with Google Maps routes, stay and fleet pages, and user sign-in.",
    stack: ["Next.js", "TypeScript", "Supabase", "Cloudinary"],
    image: "/assets/AbaCeylon.png",
    mode: "screen",
    live: "https://www.abaceylontours.com/",
    code: "https://github.com/Aba-Ceylon/frontend",
  },
  {
    name: "Gawanna.lk",
    kind: "Product design",
    summary: "Product design work for Gawanna.lk.",
    stack: ["Figma", "UI/UX"],
    image: "/assets/Gawanna.png",
    mode: "silhouette",
  },
];

const experience = [
  { period: "Aug 2026 — Now", role: "SAP DB Analyst (Graduate Engineer Trainee)", org: "HCLTech Lanka", note: "SAP HANA administration, backups, upgrades and production support." },
  { period: "Now", role: "Co-founder & Software Engineer", org: "M99 Labs", href: "https://www.m99labs.com/", note: "A software studio building websites and products for clients." },
  { period: "Jul — Dec 2025", role: "Contract Software Engineer (Full-Stack)", org: "Kyno Labs", note: "NestJS back end and React / Next.js front end for a SaaS product." },
  { period: "Jan — Dec 2024", role: "Front-End Developer (Intern)", org: "Codezilla", note: "Web apps and admin dashboards in React, TypeScript and Ant Design." },
  { period: "2021 — 2025", role: "BSc (Hons) in Information Technology", org: "SLIIT", note: "Sri Lanka Institute of Information Technology." },
];

const skills = [
  { group: "Front end", items: ["React", "Next.js", "TypeScript", "Tailwind CSS", "shadcn/ui", "GSAP"] },
  { group: "Back end", items: ["Node.js", "NestJS", "REST APIs", "Swagger / OpenAPI"] },
  { group: "Data", items: ["PostgreSQL", "Supabase", "MongoDB", "SAP HANA"] },
  { group: "Design & tools", items: ["Figma", "Git & GitHub", "Vercel", "Netlify"] },
];

const facts = [
  { value: "1.5", label: "years shipping production code" },
  { value: "04", label: "live products on the web" },
  { value: "02", label: "client sites through M99 Labs" },
];

/* ── stages of the journey ──────────────────────────────── */

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

const projectStages: Stage[] = projects.map((p, i) => {
  const imageRight = i % 2 === 0;
  return {
    id: i === 0 ? "work" : `work-${i + 1}`,
    scene: { shape: { kind: "image", src: p.image, mode: p.mode }, place: imageRight ? "right" : "left", vortexIn: i === 0 },
    side: imageRight ? "left" : "right",
    content: (
      <article className="j-card">
        <p className="j-kicker">
          <b>02</b> Selected work <span>{String(i + 1).padStart(2, "0")} / {String(projects.length).padStart(2, "0")}</span>
        </p>
        <h2 className="j-title">{p.name}</h2>
        <p className="j-sub">{p.kind}</p>
        <p className="j-body">{p.summary}</p>
        <ul className="j-chips" aria-label="Built with">
          {p.stack.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        {(p.live || p.code) && (
          <p className="j-links">
            {p.live && (
              <a href={p.live} {...ext}>
                Live site ↗
              </a>
            )}
            {p.code && (
              <a href={p.code} {...ext}>
                Source ↗
              </a>
            )}
          </p>
        )}
      </article>
    ),
  };
});

const stages: Stage[] = [
  {
    id: "top",
    scene: { shape: { kind: "image", src: "/gameOn.png", mode: "portrait" }, place: "right" },
    side: "left",
    content: (
      <div className="j-hero">
        <p className="j-status">
          <i aria-hidden="true" /> Open to full-time roles &amp; freelance projects
        </p>
        <h1 className="j-name">
          Ranjula
          <br />
          Ilukpitiya
        </h1>
        <p className="j-role">
          Full-stack <em>software engineer</em> · Colombo, Sri Lanka
        </p>
        <dl className="j-meta">
          <div>
            <dt>Age</dt>
            <dd>
              <AgeTicker dob={DOB} />
            </dd>
          </div>
          <div>
            <dt>Degree</dt>
            <dd>
              <strong>BSc (Hons) in Information Technology</strong>
              <span>Sri Lanka Institute of Information Technology (SLIIT)</span>
            </dd>
          </div>
          <div>
            <dt>Graduated</dt>
            <dd>
              <strong>March 2026</strong>
              <span>Studied 2021 — 2025</span>
            </dd>
          </div>
        </dl>
      </div>
    ),
  },
  {
    id: "about",
    scene: { shape: { kind: "text", text: "ABOUT" }, place: "top", vortexIn: true },
    side: "bottom",
    content: (
      <div className="j-about">
        <p className="j-kicker">
          <b>01</b> About
        </p>
        <div className="j-about-grid">
          <p className="j-lead">
            I design in Figma and ship in Next.js. Database, API and interface, I build the whole product, and I care
            about how it feels in someone&apos;s hands.
          </p>
          <p className="j-body">
            I started on the front end, moved into full-stack work on a SaaS product, and now build client websites
            with M99 Labs, the studio I co-founded with two friends. By day I look after enterprise SAP HANA databases
            at HCLTech, which taught me what production really means.
          </p>
          <dl className="j-facts">
            {facts.map((f) => (
              <div key={f.label}>
                <dt>{f.value}</dt>
                <dd>{f.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    ),
  },
  ...projectStages,
  {
    id: "experience",
    scene: { shape: { kind: "helix" }, place: "right", vortexIn: true },
    side: "left",
    content: (
      <div className="j-card">
        <p className="j-kicker">
          <b>03</b> Experience
        </p>
        <ol className="j-timeline">
          {experience.map((e) => (
            <li key={e.role}>
              <span className="j-period">{e.period}</span>
              <strong>{e.role}</strong>
              <span className="j-org">
                {e.href ? (
                  <a href={e.href} {...ext}>
                    {e.org} ↗
                  </a>
                ) : (
                  e.org
                )}
              </span>
              <span className="j-note">{e.note}</span>
            </li>
          ))}
        </ol>
      </div>
    ),
  },
  {
    id: "stack",
    scene: { shape: { kind: "planet" }, place: "left", vortexIn: true },
    side: "right",
    content: (
      <div className="j-card">
        <p className="j-kicker">
          <b>04</b> Stack
        </p>
        <h2 className="j-title">The toolkit</h2>
        <div className="j-skills">
          {skills.map((s) => (
            <div key={s.group}>
              <h3>{s.group}</h3>
              <ul className="j-chips">
                {s.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: "contact",
    scene: { shape: { kind: "vortex" }, place: "center", vortexIn: true },
    side: "center",
    content: (
      <div className="j-contact">
        <div>
          <p className="j-kicker">
            <b>05</b> Contact
          </p>
          <h2 className="j-big">
            Got a role
            <br />
            or a project?
          </h2>
        </div>
        <div>
          <a className="j-email" href={`mailto:${EMAIL}`}>
            {EMAIL}
          </a>
          <ul className="j-contact-links">
            {links.map((l) => (
              <li key={l.label}>
                <a href={l.href} {...ext}>
                  {l.label} ↗
                </a>
              </li>
            ))}
          </ul>
          <p className="j-foot">© {new Date().getFullYear()} Ranjula Ilukpitiya · Built with Next.js and WebGL</p>
        </div>
      </div>
    ),
  },
];

const nav = [
  { label: "Home", index: 0 },
  { label: "About", index: 1 },
  { label: "Work", index: 2 },
  { label: "Experience", index: 2 + projects.length },
  { label: "Stack", index: 3 + projects.length },
  { label: "Contact", index: 4 + projects.length },
];

export default function Home() {
  return (
    <main className="home">
      <Journey stages={stages} nav={nav} />
    </main>
  );
}
