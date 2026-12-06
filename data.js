// Curriculum data transcribed from the official SIU programme structures:
//   "M.B.A. (Operations Management) 2025-2027" (SIU 15/06/2026 R-1)
//   "M.B.A. (Operations Management) 2026-2028" (SIU 04/06/2026)
//
// track:false  -> project / internship / non-credit items with no lecture attendance
// Sessions per course = credits x 10 (3 credits = 30 classes, 2 credits = 20 classes).

const c = (code, name, credits, extra = {}) => ({ code, name, credits, track: true, ...extra });
const p = (code, name, credits) => c(code, name, credits, { track: false });

const SEM1_CORE_COMMON = [
  c("T2186", "Operations Management", 3),
  c("TM2158", "Business Statistics with Advanced Tools", 3),
  c("T2827", "Supply Chain Management", 2),
  c("T2114", "Essentials of Marketing Management", 2),
  c("TM2159", "Financial and Cost Accounting", 3),
  c("T6069", "Economics for Managers", 3),
  c("T2224", "Research Methodology", 1),
  c("T3781", "Data Driven Decisions Making with Excel", 3),
  c("T2240", "Executive Business Communication", 3),
  p("TH4788", "Health and Wellness Module I", 0),
];

const SEM4_CORE_COMMON = [
  c("T3158", "E-Business Operations", 2),
  c("T1140", "Legal Aspects of Business", 2),
  c("TM2116", "Circular Design Thinking", 2),
  c("T2290", "Leadership and Capacity Building", 2),
  p("T2804", "Six Sigma Project", 4),
];

const SEM3_ELECTIVES_COMMON = [
  c("T2181", "Supply Chain Strategy", 2),
  c("T3082", "IT Consulting", 2),
  c("T2008", "Strategic Cost Management", 2),
  c("T2029", "Operations in Financial Services", 2),
  c("T2686", "Marketing Analytics", 2),
  c("T2244", "Innovation Management", 2),
  c("T2043", "Security Analysis and Portfolio Management", 2),
  c("TM2161", "Scrum Project Management", 2),
  c("TM2160", "Technology Transfer and Absorption", 2),
  c("TM2249", "Indic Management", 2),
  c("TM2118", "Behaviourial Operations Management", 2),
  c("TM2337", "Risk, Resilience, and Geopolitics in Global Supply Chains", 2),
];

export const BATCHES = {
  "2025-2027": {
    label: "MBA (OM) 2025–2027",
    startYear: 2025,
    semesters: {
      1: {
        core: [c("T2221", "Operations Research", 3), ...SEM1_CORE_COMMON],
        electives: [],
        electiveCredits: 0,
      },
      2: {
        core: [
          c("T2795", "Supply Chain Analytics", 3),
          c("TM2156", "Operations Strategy, Planning and Execution", 3),
          c("T2618", "Project Management", 3),
          c("T3841", "Business Analytics using Python", 3),
          c("T2696", "Organizational Behaviour", 2),
          c("T2036", "Financial Management", 3),
          c("T2388", "Global Business Environment", 3),
          c("TM2115", "Six Sigma", 3),
          c("T2622", "Business Simulation", 2),
          p("T2801", "Corporate Social Responsibility Project-I", 1),
          p("TH4789", "Health and Wellness Module II", 0),
        ],
        electives: [
          c("T2175", "Procurement and Materials Management", 2),
          c("T2353", "Entrepreneurship", 2),
          c("T2403", "Business and Social Impact Management", 2),
          c("T2169", "Warehouse Management", 2),
          c("T2187", "Service Operations Management", 2),
          c("T2748", "Theory of Constraints", 2),
          c("T2783", "Corporate Governance and Ethics", 2),
          p("T2804", "Project I", 4),
        ],
        electiveCredits: 4,
      },
      3: {
        core: [
          c("T2173", "International Logistics", 2),
          c("T3938", "AI and Digital Transformation", 2),
          c("T2170", "Sustainable Supply Chain", 2),
          c("T2569", "Strategic Management", 3),
          c("T2572", "Human Resource Management", 2),
          c("T3686", "Business Process Integration in SAP", 3),
          c("TM2335", "Agentic AI Applications in Operations and Supply Chain Management", 2),
          p("T2905", "Summer Internship", 5),
          p("T2801", "Corporate Social Responsibility Project-II", 1),
          p("SMC003", "Health and Wellness", 0),
        ],
        electives: [
          ...SEM3_ELECTIVES_COMMON.slice(0, 7),
          c("T2162", "Lean Management", 2),
          ...SEM3_ELECTIVES_COMMON.slice(7),
          p("T2804", "Project II", 4),
        ],
        electiveCredits: 4,
      },
      4: {
        core: SEM4_CORE_COMMON,
        electives: [
          c("T3777", "Text Analytics", 3),
          c("T2050", "Trade Finance and FOREX Management", 3),
          c("T2752", "HR Scorecard and Analytics", 3),
          c("T2057", "Financial Econometrics", 3),
          c("T2287", "Employment Related Laws", 3),
          c("TE7651", "Smart Manufacturing and Digital Twins", 3),
          c("TM2157", "Retail and E-commerce Consumer Analytics", 3),
          c("TM2297", "Operations Technology and Security", 3),
          c("TM2336", "Business Centered Maintenance", 3),
        ],
        electiveCredits: 6,
      },
    },
  },

  "2026-2028": {
    label: "MBA (OM) 2026–2028",
    startYear: 2026,
    semesters: {
      1: {
        core: [c("TM2376", "Operations Research and Optimization Techniques", 3), ...SEM1_CORE_COMMON],
        electives: [],
        electiveCredits: 0,
      },
      2: {
        core: [
          c("TM2156", "Operations Strategy, Planning and Execution", 3),
          c("TM2378", "Supply Chain Analytics", 2),
          c("T2618", "Project Management", 3),
          c("T3841", "Business Analytics using Python", 3),
          c("T2036", "Financial Management", 3),
          c("T2388", "Global Business Environment", 3),
          c("T2622", "Business Simulation", 2),
          c("TM2383", "Strategy and Business Consulting", 2),
          c("TM2316", "Dynamics of Organisational Behaviour", 2),
          c("T2169", "Warehouse Management", 2),
          p("T2801", "Corporate Social Responsibility Project-I", 1),
          p("TH4789", "Health and Wellness Module II", 0),
        ],
        electives: [
          c("T2175", "Procurement and Materials Management", 2),
          c("T2353", "Entrepreneurship", 2),
          c("T2187", "Service Operations Management", 2),
          c("T2748", "Theory of Constraints", 2),
          c("T2783", "Corporate Governance and Ethics", 2),
          c("T2998", "Supply Chain Finance", 2),
          c("THM6195", "Universal Human Values", 2),
          p("T2804", "Project Based Learning - I", 4),
        ],
        electiveCredits: 4,
      },
      3: {
        core: [
          c("T2173", "International Logistics", 2),
          c("T2170", "Sustainable Supply Chain", 2),
          c("T3938", "AI and Digital Transformation", 2),
          c("TM2335", "Agentic AI Applications in Operations and Supply Chain Management", 2),
          c("T2572", "Human Resource Management", 2),
          c("T3686", "Business Process Integration in SAP", 3),
          c("TM2374", "Lean Six Sigma", 3),
          p("T2801", "Corporate Social Responsibility Project-II", 1),
          p("T2905", "Summer Internship", 5),
          p("SMC003", "Health and Wellness", 0),
        ],
        electives: [...SEM3_ELECTIVES_COMMON, p("T2804", "Project Based Learning - II", 4)],
        electiveCredits: 4,
      },
      4: {
        core: SEM4_CORE_COMMON,
        electives: [
          c("T2050", "Trade Finance and FOREX Management", 3),
          c("T2752", "HR Scorecard and Analytics", 3),
          c("T2057", "Financial Econometrics", 3),
          c("TE7651", "Smart Manufacturing and Digital Twins", 3),
          c("TM2157", "Retail and E-commerce Consumer Analytics", 3),
          c("TM2297", "Operations Technology and Security", 3),
          c("TM2336", "Business Centered Maintenance", 3),
        ],
        electiveCredits: 6,
      },
    },
  },
};

export const POLICY = {
  minPercent: 75,
  sessionsPerCredit: 10,
};
