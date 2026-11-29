// The settings rail: a strip of labelled icons down the left edge. Clicking an icon opens a panel with just
// that group of settings (the sidebar's matching section) and a header saying what it's for; clicking it again,
// or the panel's x, closes it. One panel at a time, so the scene stays clear.

const ICONS = {
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  links: '<circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="5" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M7.3 10.8 16.7 6.2M7.3 13.2l9.4 4.6"/>',
  spike: '<path d="M2 12h5l2-6 4 12 2-6h7"/>',
  sprout: '<path d="M12 21V11"/><path d="M12 11c0-4 3-6.5 7.5-6.5 0 4-3 6.5-7.5 6.5z"/><path d="M12 14.5c0-3-2.2-5-6-5 0 3 2.2 5 6 5z"/>',
  orbit: '<circle cx="12" cy="12" r="1.8"/><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  target: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1.5v3.5M12 19v3.5M1.5 12H5M19 12h3.5"/>',
  chain: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  build: '<rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M12 8v8M8 12h8"/>',
};

// in the order of the sidebar's sections
const PANELS = [
  { icon: "eye", label: "View", title: "View", about: "What's drawn: node sizes, the input image, the answer row, names." },
  { icon: "links", label: "Links", title: "Connections", about: "The lines between nodes: show them, and how many (strongest first)." },
  { icon: "spike", label: "Firing", title: "Neurons", about: "Watch neurons charge and fire, one millisecond tick at a time." },
  { icon: "sprout", label: "Rewire", title: "Rewiring", about: "New connections growing, unused ones pruned, and which nodes are doing it." },
  { icon: "orbit", label: "Physics", title: "Physics", about: "Force arrows and collision flashes: why and how nodes move." },
  { icon: "crop", label: "Slice", title: "Box size", about: "Cut the box down to a window or a cross-section to look at one part." },
  { icon: "target", label: "Nodes", title: "Nodes", about: "Hide nodes, show only some, or colour them: single nodes, layers, rows, columns, groups." },
  { icon: "chain", label: "Groups", title: "Custom connections", about: "Pick nodes by name to draw their connections, pairs and shapes." },
  { icon: "build", label: "Build", title: "Build network", about: "Design a new network and train it: layers, space, neurons, training." },
];

export function setupRail() {
  const sidebar = document.getElementById("sidebar");
  // each button opens the section whose heading is its title (by name, not position, so the page's section order
  // can differ from the rail's)
  const all = [...sidebar.querySelectorAll(":scope > details.section")];
  const sections = PANELS.map((p) => all.find((d) => d.querySelector("summary").textContent.trim() === p.title));
  const rail = document.getElementById("rail");
  const head = document.getElementById("panel-head");
  let open = -1;

  const buttons = PANELS.map((p, k) => {
    const b = document.createElement("button");
    b.className = "rail-btn";
    b.dataset.tip = `${p.title}: ${p.about}`;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[p.icon]}</svg><span>${p.label}</span>`;
    b.addEventListener("click", () => show(open === k ? -1 : k));
    rail.append(b);
    return b;
  });

  function show(k) {
    open = k;
    sections.forEach((s, i) => {
      if (!s) return;
      s.classList.toggle("active", i === k);
      if (i === k) s.open = true;
    });
    buttons.forEach((b, i) => b.classList.toggle("on", i === k));
    document.body.classList.toggle("no-sidebar", k < 0);
    if (k >= 0) {
      head.querySelector("h3").textContent = PANELS[k].title;
      head.querySelector("p").textContent = PANELS[k].about;
      sidebar.scrollTop = 0;
    }
  }
  // section headings no longer fold: the rail opens and closes them
  for (const s of all) s.querySelector("summary").addEventListener("click", (ev) => ev.preventDefault());
  head.querySelector("button").addEventListener("click", () => show(-1));
  show(-1);
  return { show, isOpen: () => open >= 0 };
}
