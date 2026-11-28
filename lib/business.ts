// Business profile: the facts the AI may use when writing voice-overs,
// captions and hashtags. Shared by the settings page (client) and the API (server).

export type BusinessProfile = {
  name: string;
  website: string;
  phone: string;
  email: string;
  tagline: string;
  callToAction: string;
  about: string; // who they are, values (one fact per line)
  serviceAreas: string; // one per line
  services: string; // one per line
  hours: string;
  voice: string; // tone of voice for scripts
  promo: string; // current offer / seasonal message; blank = none
  hashtags: string; // always-include hashtags, space separated
};

export const BUSINESS_FIELDS: {
  key: keyof BusinessProfile;
  label: string;
  hint?: string;
  multiline?: boolean;
  max: number;
}[] = [
  { key: "name", label: "Business name", max: 100 },
  { key: "phone", label: "Phone", max: 40 },
  { key: "website", label: "Website", max: 200 },
  { key: "email", label: "Email", max: 200 },
  { key: "tagline", label: "Tagline", max: 200 },
  {
    key: "callToAction",
    label: "Call to action",
    hint: "Every voice-over ends with this line.",
    max: 200,
  },
  {
    key: "promo",
    label: "Current promo or message (optional)",
    hint: "E.g. “10% off staining through December”. Leave blank when there's no offer.",
    multiline: true,
    max: 600,
  },
  { key: "serviceAreas", label: "Service areas", hint: "One per line.", multiline: true, max: 1000 },
  { key: "services", label: "Services", hint: "One per line.", multiline: true, max: 2000 },
  {
    key: "about",
    label: "About the business",
    hint: "Facts the AI may mention, one per line. Only true facts: the AI won't invent anything else.",
    multiline: true,
    max: 2000,
  },
  { key: "hours", label: "Hours", max: 200 },
  { key: "voice", label: "Tone of voice", multiline: true, max: 600 },
  {
    key: "hashtags",
    label: "Always-include hashtags",
    hint: "Space separated. The AI adds job-specific ones.",
    max: 400,
  },
];

export const DEFAULT_BUSINESS: BusinessProfile = {
  name: "Fence Gentz",
  website: "fencegentztx.com",
  phone: "832-689-3134",
  email: "sales@fencegentztx.com",
  tagline: "Quality Fencing. Affordable prices.",
  callToAction: "It makes sense, call the Gentz!",
  about: [
    "Locally owned and operated in Northwest Houston.",
    "Owner Rian Aplanalp leads every fence crew himself.",
    "Licensed and insured. Free estimates.",
    "Member of the American Fence Association.",
    "Motto: perfection comes standard.",
    "Values: craftsmanship, honesty, doing what they say and standing behind their work.",
    "Personal service, because they are not a huge fence company.",
  ].join("\n"),
  serviceAreas: ["Spring", "Tomball", "The Woodlands", "Conroe", "Northwest Houston"].join("\n"),
  services: [
    "Horizontal modern cedar fences",
    "Cedar fences with top cap",
    "Vertical picket privacy fences",
    "Friendly-neighbor privacy fences",
    "Ornamental aluminum",
    "Vinyl",
    "Chain link",
    "Pet-friendly fences",
    "Rail / farm fences",
    "Brick and stone",
    "Custom gates",
    "Fence staining (detailed stain process)",
    "Pressure washing",
    "Garbage can / pool equipment barrier fences",
  ].join("\n"),
  hours: "Monday - Friday, 8:00am - 5:00pm",
  voice:
    "Friendly, local, confident Texas neighbor. Plain words, short sentences. Never salesy hype, never cheesy.",
  promo: "",
  hashtags: "#FenceGentz #HoustonFence",
};

/** Keep only known string fields, trimmed and length-limited. Missing fields fall back to defaults. */
export function sanitizeBusiness(input: unknown): BusinessProfile {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_BUSINESS };
  for (const f of BUSINESS_FIELDS) {
    const v = src[f.key];
    if (typeof v === "string") out[f.key] = v.replace(/\r\n/g, "\n").trim().slice(0, f.max);
  }
  return out;
}

const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Ready-to-paste block for the AI system prompt ("ABOUT THE BUSINESS"). */
export function businessToPrompt(b: BusinessProfile): string {
  const out: string[] = [];
  const contact = [
    b.name && `Name: ${b.name}`,
    b.website && `Website: ${b.website}`,
    b.phone && `Phone: ${b.phone}`,
    b.email && `Email: ${b.email}`,
  ].filter(Boolean);
  if (contact.length) out.push(`- ${contact.join(". ")}`);
  if (b.tagline) out.push(`- Tagline: "${b.tagline}"`);
  if (b.callToAction) out.push(`- Call to action: "${b.callToAction}"`);
  for (const l of lines(b.about)) out.push(`- ${l}`);
  if (lines(b.serviceAreas).length) out.push(`- Serves: ${lines(b.serviceAreas).join(", ")} and surrounding areas.`);
  if (lines(b.services).length) out.push(`- Services: ${lines(b.services).join("; ")}.`);
  if (b.hours) out.push(`- Hours: ${b.hours}`);
  if (b.voice) out.push(`- Voice: ${b.voice}`);
  if (b.promo) out.push(`- CURRENT PROMO (mention it in the caption, and in the voice-over if it fits): ${b.promo}`);
  if (b.hashtags) out.push(`- Always include these hashtags: ${b.hashtags}`);
  return out.join("\n");
}
