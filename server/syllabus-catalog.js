/**
 * DOUBT2QUEST — Verified Multi-Track Syllabus Catalog
 *
 * Every track explicitly declares:
 *  - code, name, shortName, category, session, source, verification_status, disclaimer
 *  - subjects: [{ name, code, notes, topics: [{ chapter, title, subtopics, difficulty_label, resource_type, order_index }] }]
 *
 * Official sources checked (2025-26 / 2026-27 cycle):
 *  - CBSE Class 11 & 12: cbseacademic.nic.in (rationalized NCERT curriculum; dropped chapters excluded)
 *  - JEE Main: jeemain.nta.nic.in (NTA Paper 1 rationalized 20/20/14 unit structure)
 *  - JEE Advanced: jeeadv.ac.in (IIT JAB comprehensive analytical syllabus)
 *  - NEET UG: nmc.org.in & neet.nta.nic.in (NMC UGMEB 20/20/10 unit structure)
 *  - BTech CSE / CSE-AIML: Explicitly marked as a flexible starter template (varies by university & regulation).
 */

function expandTopics(chapters) {
  const list = [];
  let idx = 1;
  for (const ch of chapters) {
    const chLabel = ch.chapter;
    const topics = ch.topics || [];
    for (const t of topics) {
      if (typeof t === "string") {
        list.push({
          order_index: idx++,
          chapter: chLabel,
          title: t,
          subtopics: ch.subtopics || "",
          difficulty_label: ch.difficulty_label || "",
          resource_type: ch.resource_type || "concept",
          notes: ch.notes || "",
        });
      } else {
        list.push({
          order_index: idx++,
          chapter: t.chapter || chLabel,
          title: t.title,
          subtopics: t.subtopics || ch.subtopics || "",
          difficulty_label: t.difficulty_label || ch.difficulty_label || "",
          resource_type: t.resource_type || ch.resource_type || "concept",
          notes: t.notes || ch.notes || "",
        });
      }
    }
  }
  return list;
}

export const SYLLABUS_TRACKS = {
  cbse_11: {
    code: "cbse_11",
    name: "CBSE Class 11 (Session 2025–26)",
    short_name: "CBSE Class 11",
    category: "school",
    session: "2025–26 (Rationalized NCERT)",
    source: "https://cbseacademic.nic.in — Senior Secondary Curriculum (XI–XII)",
    verification_status: "verified_unit_structure",
    disclaimer:
      "Aligned with rationalized CBSE/NCERT 2025–26 unit structure (dropped chapters such as States of Matter, Hydrogen, s-Block, Environmental Chemistry, and Mathematical Reasoning are excluded). Upload your school's subject PDF for subtopic-level weighting.",
    default_subjects: ["Physics", "Chemistry", "Mathematics", "Computer Science", "English Core"],
    subjects: [
      {
        name: "Physics (Class 11)",
        code: "042",
        notes: "CBSE Code 042 — Theory 70 marks, Practical 30 marks.",
        topics: expandTopics([
          { chapter: "Unit I: Physical World and Measurement", difficulty_label: "NCERT", topics: ["Units and Measurements"] },
          { chapter: "Unit II: Kinematics", difficulty_label: "NCERT", topics: ["Motion in a Straight Line", "Motion in a Plane"] },
          { chapter: "Unit III: Laws of Motion", difficulty_label: "NCERT", topics: ["Laws of Motion & Friction", "Circular Motion Dynamics"] },
          { chapter: "Unit IV: Work, Energy and Power", difficulty_label: "NCERT", topics: ["Work, Energy and Power", "Collisions in One & Two Dimensions"] },
          { chapter: "Unit V: System of Particles and Rotational Motion", difficulty_label: "NCERT", topics: ["Centre of Mass & Linear Momentum", "Torque, Angular Momentum & Moment of Inertia"] },
          { chapter: "Unit VI: Gravitation", difficulty_label: "NCERT", topics: ["Universal Law of Gravitation & Kepler's Laws", "Gravitational Potential & Satellites"] },
          { chapter: "Unit VII: Properties of Bulk Matter", difficulty_label: "NCERT", topics: ["Mechanical Properties of Solids", "Mechanical Properties of Fluids", "Thermal Properties of Matter"] },
          { chapter: "Unit VIII: Thermodynamics", difficulty_label: "NCERT", topics: ["Laws of Thermodynamics", "Thermodynamic Processes"] },
          { chapter: "Unit IX: Kinetic Theory of Gases", difficulty_label: "NCERT", topics: ["Behaviour of Perfect Gases & Kinetic Theory"] },
          { chapter: "Unit X: Oscillations and Waves", difficulty_label: "NCERT", topics: ["Oscillations (SHM)", "Waves & Superposition"] },
        ]),
      },
      {
        name: "Chemistry (Class 11)",
        code: "043",
        notes: "CBSE Code 043 — Rationalized 9-unit NCERT structure (70 Theory + 30 Practical).",
        topics: expandTopics([
          { chapter: "Unit 1: Some Basic Concepts of Chemistry", difficulty_label: "NCERT", topics: ["Mole Concept & Stoichiometry", "Atomic & Molecular Masses"] },
          { chapter: "Unit 2: Structure of Atom", difficulty_label: "NCERT", topics: ["Bohr Model & Quantum Mechanical Model", "Quantum Numbers & Electronic Configuration"] },
          { chapter: "Unit 3: Classification of Elements & Periodicity", difficulty_label: "NCERT", topics: ["Modern Periodic Table & Periodic Trends"] },
          { chapter: "Unit 4: Chemical Bonding & Molecular Structure", difficulty_label: "NCERT", topics: ["VSEPR Theory & Hybridization", "Molecular Orbital Theory & Hydrogen Bonding"] },
          { chapter: "Unit 5: Chemical Thermodynamics", difficulty_label: "NCERT", topics: ["First Law, Enthalpy & Hess's Law", "Entropy & Gibbs Free Energy"] },
          { chapter: "Unit 6: Equilibrium", difficulty_label: "NCERT", topics: ["Chemical Equilibrium & Le Chatelier's Principle", "Ionic Equilibrium, pH & Buffers"] },
          { chapter: "Unit 7: Redox Reactions", difficulty_label: "NCERT", topics: ["Oxidation Number & Balancing Redox Equations"] },
          { chapter: "Unit 8: Organic Chemistry — Basic Principles", difficulty_label: "NCERT", topics: ["IUPAC Nomenclature & Isomerism", "Electronic Effects & Reaction Mechanisms"] },
          { chapter: "Unit 9: Hydrocarbons", difficulty_label: "NCERT", topics: ["Alkanes, Alkenes & Alkynes", "Aromatic Hydrocarbons (Benzene)"] },
        ]),
      },
      {
        name: "Mathematics (Class 11)",
        code: "041",
        notes: "CBSE Code 041 — 80 Theory + 20 Internal Assessment.",
        topics: expandTopics([
          { chapter: "Unit I: Sets and Functions", difficulty_label: "NCERT", topics: ["Sets", "Relations and Functions", "Trigonometric Functions"] },
          { chapter: "Unit II: Algebra", difficulty_label: "NCERT", topics: ["Complex Numbers and Quadratic Equations", "Linear Inequalities", "Permutations and Combinations", "Binomial Theorem", "Sequence and Series"] },
          { chapter: "Unit III: Coordinate Geometry", difficulty_label: "NCERT", topics: ["Straight Lines", "Conic Sections (Circle, Parabola, Ellipse, Hyperbola)", "Introduction to 3D Geometry"] },
          { chapter: "Unit IV: Calculus", difficulty_label: "NCERT", topics: ["Limits and Derivatives"] },
          { chapter: "Unit V: Statistics and Probability", difficulty_label: "NCERT", topics: ["Statistics (Measures of Dispersion)", "Probability"] },
        ]),
      },
      {
        name: "Biology (Class 11)",
        code: "044",
        notes: "CBSE Code 044 — 5 Core Units (70 Theory + 30 Practical).",
        topics: expandTopics([
          { chapter: "Unit I: Diversity of Living Organisms", difficulty_label: "NCERT", topics: ["The Living World", "Biological Classification", "Plant Kingdom", "Animal Kingdom"] },
          { chapter: "Unit II: Structural Organisation in Plants & Animals", difficulty_label: "NCERT", topics: ["Morphology of Flowering Plants", "Anatomy of Flowering Plants", "Structural Organisation in Animals"] },
          { chapter: "Unit III: Cell — Structure and Function", difficulty_label: "NCERT", topics: ["Cell: The Unit of Life", "Biomolecules", "Cell Cycle and Cell Division"] },
          { chapter: "Unit IV: Plant Physiology", difficulty_label: "NCERT", topics: ["Photosynthesis in Higher Plants", "Respiration in Plants", "Plant Growth and Development"] },
          { chapter: "Unit V: Human Physiology", difficulty_label: "NCERT", topics: ["Breathing and Exchange of Gases", "Body Fluids and Circulation", "Excretory Products & Elimination", "Locomotion and Movement", "Neural Control and Coordination", "Chemical Coordination and Integration"] },
        ]),
      },
      {
        name: "English Core (Class 11)",
        code: "301",
        notes: "CBSE Code 301 — Hornbill & Snapshots + Reading & Creative Writing.",
        topics: expandTopics([
          { chapter: "Section A: Reading Skills", difficulty_label: "NCERT", topics: ["Unseen Comprehension Passages", "Note Making and Summarizing"] },
          { chapter: "Section B: Grammar & Creative Writing", difficulty_label: "NCERT", topics: ["Integrated Grammar (Tenses, Clauses, Re-ordering)", "Classified Advertisements & Posters", "Speech and Debate Writing"] },
          { chapter: "Section C: Literature (Hornbill & Snapshots)", difficulty_label: "NCERT", topics: ["Hornbill Prose Chapters", "Hornbill Poetry Selections", "Snapshots Supplementary Reader"] },
        ]),
      },
      {
        name: "Computer Science (Class 11)",
        code: "083",
        notes: "CBSE Code 083 — Python Programming & Computer Systems.",
        topics: expandTopics([
          { chapter: "Unit I: Computer Systems and Organisation", difficulty_label: "NCERT", topics: ["Basic Computer Organisation & Memory", "Boolean Logic & Number Systems", "Encoding Schemes (ASCII, Unicode)"] },
          { chapter: "Unit II: Computational Thinking & Programming – 1", difficulty_label: "NCERT", topics: ["Python Basics, Data Types & Operators", "Flow of Control (Conditionals & Loops)", "Strings, Lists, Tuples & Dictionaries", "Python Standard Modules (math, random, statistics)"] },
          { chapter: "Unit III: Society, Law and Ethics", difficulty_label: "NCERT", topics: ["Digital Footprints & Cyber Safety", "IPR, Plagiarism & Open Source Licenses"] },
        ]),
      },
      {
        name: "Informatics Practices (Class 11)",
        code: "065",
        notes: "CBSE Code 065 — Python, SQL Databases & Emerging Trends.",
        topics: expandTopics([
          { chapter: "Unit 1: Introduction to Computer System", difficulty_label: "NCERT", topics: ["Evolution of Computing & Hardware/Software Components"] },
          { chapter: "Unit 2: Introduction to Python", difficulty_label: "NCERT", topics: ["Python Fundamentals & Control Structures", "Lists and Dictionaries"] },
          { chapter: "Unit 3: Database Concepts & SQL", difficulty_label: "NCERT", topics: ["Relational Data Model & Keys", "MySQL DDL/DML Queries & Clauses"] },
          { chapter: "Unit 4: Introduction to Emerging Trends", difficulty_label: "NCERT", topics: ["AI, IoT, Cloud, Grid Computing & Blockchain"] },
        ]),
      },
      {
        name: "Physical Education (Class 11)",
        code: "048",
        notes: "CBSE Code 048 — 10 Theory Units (70 Theory + 30 Practical).",
        topics: expandTopics([
          { chapter: "Units 1–5: Foundations & Health", difficulty_label: "NCERT", topics: ["Changing Trends & Career in Physical Education", "Olympism Value Education", "Yoga", "Physical Education & Sports for CWSN", "Physical Fitness, Wellness & Lifestyle"] },
          { chapter: "Units 6–10: Science & Training", difficulty_label: "NCERT", topics: ["Test, Measurement and Evaluation", "Fundamentals of Anatomy & Physiology in Sports", "Fundamentals of Kinesiology & Biomechanics", "Psychology and Sports", "Training and Doping in Sports"] },
        ]),
      },
      {
        name: "Accountancy (Class 11)",
        code: "055",
        notes: "CBSE Code 055 — Financial Accounting I & II (Commerce stream).",
        topics: expandTopics([
          { chapter: "Unit 1: Theoretical Framework", difficulty_label: "NCERT", topics: ["Introduction to Accounting", "Theory Base of Accounting"] },
          { chapter: "Unit 2: Accounting Process", difficulty_label: "NCERT", topics: ["Recording of Transactions (Journal, Ledger & Cash Book)", "Bank Reconciliation Statement", "Depreciation, Provisions and Reserves", "Trial Balance and Rectification of Errors"] },
          { chapter: "Unit 3: Financial Statements", difficulty_label: "NCERT", topics: ["Financial Statements of Sole Proprietorship"] },
        ]),
      },
      {
        name: "Business Studies (Class 11)",
        code: "054",
        notes: "CBSE Code 054 — Foundations of Business & Finance (Commerce stream).",
        topics: expandTopics([
          { chapter: "Part A: Foundations of Business", difficulty_label: "NCERT", topics: ["Evolution & Fundamentals of Business", "Forms of Business Organisations", "Public, Private & Global Enterprises", "Business Services", "Emerging Modes of Business", "Social Responsibility & Business Ethics"] },
          { chapter: "Part B: Finance and Trade", difficulty_label: "NCERT", topics: ["Sources of Business Finance", "Small Business and Enterprises", "Internal Trade & International Business"] },
        ]),
      },
      {
        name: "Economics (Class 11)",
        code: "030",
        notes: "CBSE Code 030 — Statistics for Economics & Microeconomics.",
        topics: expandTopics([
          { chapter: "Part A: Statistics for Economics", difficulty_label: "NCERT", topics: ["Collection, Organisation & Presentation of Data", "Measures of Central Tendency", "Correlation & Index Numbers"] },
          { chapter: "Part B: Introductory Microeconomics", difficulty_label: "NCERT", topics: ["Consumer's Equilibrium and Demand", "Producer Behaviour and Supply", "Forms of Market and Price Determination"] },
        ]),
      },
      {
        name: "History (Class 11)",
        code: "027",
        notes: "CBSE Code 027 — Themes in World History (Humanities/Arts).",
        topics: expandTopics([
          { chapter: "Section A: Early Societies & Empires", difficulty_label: "NCERT", topics: ["Writing and City Life (Mesopotamia)", "An Empire Across Three Continents", "Nomadic Empires"] },
          { chapter: "Section B: Changing Traditions", difficulty_label: "NCERT", topics: ["The Three Orders", "Changing Cultural Traditions"] },
          { chapter: "Section C: Paths to Modernisation", difficulty_label: "NCERT", topics: ["Displacing Indigenous Peoples", "Paths to Modernisation"] },
        ]),
      },
      {
        name: "Political Science (Class 11)",
        code: "028",
        notes: "CBSE Code 028 — Indian Constitution at Work & Political Theory.",
        topics: expandTopics([
          { chapter: "Part A: Indian Constitution at Work", difficulty_label: "NCERT", topics: ["Constitution: Why and How & Rights", "Election and Representation", "Executive, Legislature & Judiciary", "Federalism & Local Governments"] },
          { chapter: "Part B: Political Theory", difficulty_label: "NCERT", topics: ["Freedom, Equality & Social Justice", "Rights, Citizenship & Nationalism", "Secularism"] },
        ]),
      },
      {
        name: "Psychology (Class 11)",
        code: "037",
        notes: "CBSE Code 037 — Foundations of Psychology (Humanities/Arts).",
        topics: expandTopics([
          { chapter: "Units 1–4: Foundations & Development", difficulty_label: "NCERT", topics: ["What is Psychology & Methods of Enquiry", "Human Development", "Sensory, Attentional and Perceptual Processes"] },
          { chapter: "Units 5–8: Cognition & Motivation", difficulty_label: "NCERT", topics: ["Learning & Human Memory", "Thinking & Language", "Motivation and Emotion"] },
        ]),
      },
    ],
  },

  cbse_12: {
    code: "cbse_12",
    name: "CBSE Class 12 (Session 2025–26)",
    short_name: "CBSE Class 12",
    category: "school",
    session: "2025–26 (Rationalized NCERT)",
    source: "https://cbseacademic.nic.in — Senior Secondary Curriculum (XI–XII)",
    verification_status: "verified_unit_structure",
    disclaimer:
      "Aligned with CBSE/NCERT 2025–26 Senior Secondary Class 12 curriculum. Separate from Class 11. Upload official school/board blueprints or practical PDFs for detailed marks breakdown.",
    default_subjects: ["Physics", "Chemistry", "Mathematics", "Computer Science", "English Core"],
    subjects: [
      {
        name: "Physics (Class 12)",
        code: "042",
        notes: "CBSE Code 042 — 9 Units (70 Theory + 30 Practical).",
        topics: expandTopics([
          { chapter: "Unit I: Electrostatics", difficulty_label: "NCERT", topics: ["Electric Charges and Fields", "Electrostatic Potential and Capacitance"] },
          { chapter: "Unit II: Current Electricity", difficulty_label: "NCERT", topics: ["Ohm's Law, Drift Velocity & Kirchhoff's Laws"] },
          { chapter: "Unit III: Magnetic Effects of Current & Magnetism", difficulty_label: "NCERT", topics: ["Moving Charges and Magnetism", "Magnetism and Matter"] },
          { chapter: "Unit IV: EMI and Alternating Currents", difficulty_label: "NCERT", topics: ["Electromagnetic Induction", "Alternating Current & LCR Circuits"] },
          { chapter: "Unit V: Electromagnetic Waves", difficulty_label: "NCERT", topics: ["Displacement Current & EM Spectrum"] },
          { chapter: "Unit VI: Optics", difficulty_label: "NCERT", topics: ["Ray Optics and Optical Instruments", "Wave Optics (Interference & Diffraction)"] },
          { chapter: "Unit VII: Dual Nature of Radiation & Matter", difficulty_label: "NCERT", topics: ["Photoelectric Effect & de Broglie Wavelength"] },
          { chapter: "Unit VIII: Atoms and Nuclei", difficulty_label: "NCERT", topics: ["Atoms (Bohr Model)", "Nuclei (Mass Defect, Binding Energy & Reactions)"] },
          { chapter: "Unit IX: Electronic Devices", difficulty_label: "NCERT", topics: ["Semiconductor Electronics: Materials & Diodes"] },
        ]),
      },
      {
        name: "Chemistry (Class 12)",
        code: "043",
        notes: "CBSE Code 043 — 10 Rationalized Units (70 Theory + 30 Practical).",
        topics: expandTopics([
          { chapter: "Unit 1: Solutions", difficulty_label: "NCERT", topics: ["Concentration Terms, Raoult's Law & Colligative Properties"] },
          { chapter: "Unit 2: Electrochemistry", difficulty_label: "NCERT", topics: ["Nernst Equation, Conductance & Faraday's Laws"] },
          { chapter: "Unit 3: Chemical Kinetics", difficulty_label: "NCERT", topics: ["Rate Laws, Order, Half-Life & Arrhenius Equation"] },
          { chapter: "Unit 4: The d- and f-Block Elements", difficulty_label: "NCERT", topics: ["Transition Elements & Lanthanoids/Actinoids"] },
          { chapter: "Unit 5: Coordination Compounds", difficulty_label: "NCERT", topics: ["Nomenclature, Isomerism, VBT & Crystal Field Theory"] },
          { chapter: "Unit 6: Haloalkanes and Haloarenes", difficulty_label: "NCERT", topics: ["SN1/SN2 Mechanisms & Reactions"] },
          { chapter: "Unit 7: Alcohols, Phenols and Ethers", difficulty_label: "NCERT", topics: ["Preparation, Properties & Mechanisms"] },
          { chapter: "Unit 8: Aldehydes, Ketones & Carboxylic Acids", difficulty_label: "NCERT", topics: ["Nucleophilic Addition & Named Reactions"] },
          { chapter: "Unit 9: Amines", difficulty_label: "NCERT", topics: ["Basicity, Preparation & Diazonium Salts"] },
          { chapter: "Unit 10: Biomolecules", difficulty_label: "NCERT", topics: ["Carbohydrates, Proteins, Vitamins & Nucleic Acids"] },
        ]),
      },
      {
        name: "Mathematics (Class 12)",
        code: "041",
        notes: "CBSE Code 041 — 6 Core Units (80 Theory + 20 Internal Assessment).",
        topics: expandTopics([
          { chapter: "Unit I: Relations and Functions", difficulty_label: "NCERT", topics: ["Relations and Functions", "Inverse Trigonometric Functions"] },
          { chapter: "Unit II: Algebra", difficulty_label: "NCERT", topics: ["Matrices", "Determinants"] },
          { chapter: "Unit III: Calculus", difficulty_label: "NCERT", topics: ["Continuity and Differentiability", "Applications of Derivatives", "Integrals (Indefinite & Definite)", "Applications of Integrals", "Differential Equations"] },
          { chapter: "Unit IV: Vectors and 3D Geometry", difficulty_label: "NCERT", topics: ["Vectors", "Three-Dimensional Geometry"] },
          { chapter: "Unit V: Linear Programming", difficulty_label: "NCERT", topics: ["Graphical Linear Programming Problems"] },
          { chapter: "Unit VI: Probability", difficulty_label: "NCERT", topics: ["Conditional Probability, Bayes' Theorem & Distributions"] },
        ]),
      },
      {
        name: "Biology (Class 12)",
        code: "044",
        notes: "CBSE Code 044 — 5 Core Units (70 Theory + 30 Practical).",
        topics: expandTopics([
          { chapter: "Unit VI: Reproduction", difficulty_label: "NCERT", topics: ["Sexual Reproduction in Flowering Plants", "Human Reproduction", "Reproductive Health"] },
          { chapter: "Unit VII: Genetics and Evolution", difficulty_label: "NCERT", topics: ["Principles of Inheritance and Variation", "Molecular Basis of Inheritance", "Evolution"] },
          { chapter: "Unit VIII: Biology and Human Welfare", difficulty_label: "NCERT", topics: ["Human Health and Disease", "Microbes in Human Welfare"] },
          { chapter: "Unit IX: Biotechnology & Its Applications", difficulty_label: "NCERT", topics: ["Biotechnology: Principles and Processes", "Biotechnology and Its Applications"] },
          { chapter: "Unit X: Ecology and Environment", difficulty_label: "NCERT", topics: ["Organisms and Populations", "Ecosystem", "Biodiversity and Conservation"] },
        ]),
      },
      {
        name: "English Core (Class 12)",
        code: "301",
        notes: "CBSE Code 301 — Flamingo & Vistas + Reading & Creative Writing.",
        topics: expandTopics([
          { chapter: "Section A: Reading Skills", difficulty_label: "NCERT", topics: ["Unseen Discursive & Case-based Passages"] },
          { chapter: "Section B: Creative Writing Skills", difficulty_label: "NCERT", topics: ["Notice, Invitations & Replies", "Letter to Editor & Job Application", "Article and Report Writing"] },
          { chapter: "Section C: Literature (Flamingo & Vistas)", difficulty_label: "NCERT", topics: ["Flamingo Prose Chapters", "Flamingo Poetry Selections", "Vistas Supplementary Reader"] },
        ]),
      },
      {
        name: "Computer Science (Class 12)",
        code: "083",
        notes: "CBSE Code 083 — Functions, File Handling, Networks & SQL.",
        topics: expandTopics([
          { chapter: "Unit I: Computational Thinking & Programming – 2", difficulty_label: "NCERT", topics: ["Functions, Scope & Arguments", "File Handling (Text, Binary, CSV)", "Data Structure: Stack Operations in Python"] },
          { chapter: "Unit II: Computer Networks", difficulty_label: "NCERT", topics: ["Networking Concepts, Devices & Topologies", "Protocols (HTTP, TCP/IP, FTP, SMTP) & Web Basics"] },
          { chapter: "Unit III: Database Management", difficulty_label: "NCERT", topics: ["Relational Model & SQL Queries (GROUP BY, Joins)", "Python–MySQL Connectivity"] },
        ]),
      },
      {
        name: "Informatics Practices (Class 12)",
        code: "065",
        notes: "CBSE Code 065 — Pandas, Matplotlib, SQL & Societal Impacts.",
        topics: expandTopics([
          { chapter: "Unit 1: Data Handling using Pandas & Visualization", difficulty_label: "NCERT", topics: ["Series & DataFrames in Pandas", "Data Visualization using Matplotlib"] },
          { chapter: "Unit 2: Database Query using SQL", difficulty_label: "NCERT", topics: ["Math, Text, Date & Aggregate SQL Functions", "GROUP BY, HAVING & Joins"] },
          { chapter: "Unit 3: Introduction to Computer Networks", difficulty_label: "NCERT", topics: ["Network Types, Devices, Topologies & Internet Security"] },
          { chapter: "Unit 4: Societal Impacts", difficulty_label: "NCERT", topics: ["Digital Footprint, Cyber Laws, IPR & E-Waste"] },
        ]),
      },
      {
        name: "Physical Education (Class 12)",
        code: "048",
        notes: "CBSE Code 048 — 10 Official Theory Units.",
        topics: expandTopics([
          { chapter: "Units 1–5", difficulty_label: "NCERT", topics: ["Management of Sporting Events", "Children and Women in Sports", "Yoga as Preventive Measure for Lifestyle Disease", "Physical Education & Sports for CWSN", "Sports and Nutrition"] },
          { chapter: "Units 6–10", difficulty_label: "NCERT", topics: ["Test and Measurement in Sports", "Physiology and Injuries in Sports", "Biomechanics and Sports", "Psychology and Sports", "Training in Sports"] },
        ]),
      },
      {
        name: "Accountancy (Class 12)",
        code: "055",
        notes: "CBSE Code 055 — Partnership, Companies & Financial Analysis (Commerce stream).",
        topics: expandTopics([
          { chapter: "Part A: Partnership Firms", difficulty_label: "NCERT", topics: ["Accounting for Partnership: Basic Concepts", "Admission, Retirement & Death of a Partner", "Dissolution of Partnership Firm"] },
          { chapter: "Part A: Company Accounts", difficulty_label: "NCERT", topics: ["Accounting for Share Capital", "Issue and Redemption of Debentures"] },
          { chapter: "Part B: Financial Statement Analysis", difficulty_label: "NCERT", topics: ["Financial Statements & Ratio Analysis", "Cash Flow Statement"] },
        ]),
      },
      {
        name: "Business Studies (Class 12)",
        code: "054",
        notes: "CBSE Code 054 — Management & Business Finance (Commerce stream).",
        topics: expandTopics([
          { chapter: "Part A: Principles & Functions of Management", difficulty_label: "NCERT", topics: ["Nature, Significance & Principles of Management", "Business Environment & Planning", "Organising & Staffing", "Directing & Controlling"] },
          { chapter: "Part B: Business Finance & Marketing", difficulty_label: "NCERT", topics: ["Financial Management & Financial Markets", "Marketing Management", "Consumer Protection"] },
        ]),
      },
      {
        name: "Economics (Class 12)",
        code: "030",
        notes: "CBSE Code 030 — Macroeconomics & Indian Economic Development.",
        topics: expandTopics([
          { chapter: "Part A: Introductory Macroeconomics", difficulty_label: "NCERT", topics: ["National Income and Related Aggregates", "Money and Banking", "Determination of Income and Employment", "Government Budget & Balance of Payments"] },
          { chapter: "Part B: Indian Economic Development", difficulty_label: "NCERT", topics: ["Development Experience (1947–90) & Reforms", "Current Challenges Facing Indian Economy", "Comparative Development Experiences"] },
        ]),
      },
      {
        name: "History (Class 12)",
        code: "027",
        notes: "CBSE Code 027 — Themes in Indian History (Humanities/Arts).",
        topics: expandTopics([
          { chapter: "Part I: Ancient Indian History", difficulty_label: "NCERT", topics: ["Bricks, Beads and Bones (Harappan Civilisation)", "Kings, Farmers and Towns", "Kinship, Caste and Class", "Thinkers, Beliefs and Buildings"] },
          { chapter: "Part II: Medieval Indian History", difficulty_label: "NCERT", topics: ["Bhakti-Sufi Traditions", "An Imperial Capital: Vijayanagara", "Peasants, Zamindars and the State"] },
          { chapter: "Part III: Modern Indian History", difficulty_label: "NCERT", topics: ["Colonialism and the Countryside", "Rebels and the Raj (1857)", "Mahatma Gandhi & Nationalist Movement", "Framing the Constitution"] },
        ]),
      },
      {
        name: "Political Science (Class 12)",
        code: "028",
        notes: "CBSE Code 028 — Contemporary World Politics & Politics in India.",
        topics: expandTopics([
          { chapter: "Part A: Contemporary World Politics", difficulty_label: "NCERT", topics: ["End of Bipolarity & Contemporary Centres of Power", "Contemporary South Asia & International Organisations", "Security, Environment & Globalisation"] },
          { chapter: "Part B: Politics in India Since Independence", difficulty_label: "NCERT", topics: ["Challenges of Nation-Building", "Era of One-Party Dominance & Planned Development", "India's External Relations", "Recent Developments in Indian Politics"] },
        ]),
      },
      {
        name: "Psychology (Class 12)",
        code: "037",
        notes: "CBSE Code 037 — Applied Psychology (Humanities/Arts).",
        topics: expandTopics([
          { chapter: "Units 1–4: Individual Differences & Health", difficulty_label: "NCERT", topics: ["Variations in Psychological Attributes", "Self and Personality", "Meeting Life Challenges", "Psychological Disorders"] },
          { chapter: "Units 5–7: Therapy & Social Psychology", difficulty_label: "NCERT", topics: ["Therapeutic Approaches", "Attitude and Social Cognition", "Social Influence and Group Processes"] },
        ]),
      },
    ],
  },

  btech_cse: {
    code: "btech_cse",
    name: "BTech CSE (Starter Template)",
    short_name: "BTech CSE",
    category: "college",
    session: "Flexible Starter Template (Non-Official)",
    source: "Custom starter taxonomy — NOT an official university syllabus. Upload your university/regulation syllabus PDF to align exact credits and units.",
    verification_status: "starter_template",
    disclaimer:
      "BTech syllabi differ by university, academic regulation, and semester. This is a starter structure organized by Year → Semester → Subjects → Units → Topics, NOT an official university syllabus. Upload your university syllabus PDF anytime.",
    default_subjects: [
      "Programming Fundamentals",
      "Engineering & CS Mathematics",
      "Data Structures and Algorithms",
      "Computer Fundamentals",
    ],
    subjects: [
      {
        name: "Programming Fundamentals",
        code: "CSE-PROG",
        notes: "Year 1 starter module — customize to match your university's regulation.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: C & Problem Solving", difficulty_label: "Starter Template", topics: ["Problem Solving & Algorithms", "C Programming Fundamentals", "Functions, Pointers & File I/O"] },
          { chapter: "Year 1 · Sem 2 · Unit 2: Python & OOP", difficulty_label: "Starter Template", topics: ["Python Programming", "Java Programming", "Object-Oriented Programming"] },
        ]),
      },
      {
        name: "Engineering & CS Mathematics",
        code: "CSE-MATH",
        notes: "Years 1–2 foundational mathematics starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: Calculus & Linear Algebra", difficulty_label: "Starter Template", topics: ["Calculus", "Linear Algebra", "Engineering Mathematics"] },
          { chapter: "Year 2 · Sem 3 · Unit 2: Discrete Math & Stats", difficulty_label: "Starter Template", topics: ["Discrete Mathematics", "Probability", "Statistics"] },
        ]),
      },
      {
        name: "Data Structures and Algorithms",
        code: "CSE-DSA",
        notes: "Year 2 core DSA sequence linked with DOUBT2QUEST Practice Playground.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 3 · Unit 1: Linear Structures", difficulty_label: "Starter Template", topics: ["Arrays", "Strings", "Searching", "Sorting", "Linked Lists", "Stacks", "Queues", "Recursion"] },
          { chapter: "Year 2 · Sem 3 · Unit 2: Non-Linear Structures", difficulty_label: "Starter Template", topics: ["Trees", "Binary Search Trees", "Heaps", "Hashing", "Graphs"] },
          { chapter: "Year 2 · Sem 4 · Unit 3: Algorithm Design", difficulty_label: "Starter Template", topics: ["Greedy Algorithms", "Backtracking", "Dynamic Programming", "Time and Space Complexity"] },
        ]),
      },
      {
        name: "Computer Fundamentals",
        code: "CSE-CORE",
        notes: "Years 2–3 systems, networking & database starter template.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 4 · Unit 1: Hardware & Systems", difficulty_label: "Starter Template", topics: ["Digital Logic", "Computer Organization and Architecture", "Operating Systems"] },
          { chapter: "Year 3 · Sem 5 · Unit 2: Networks & DBMS", difficulty_label: "Starter Template", topics: ["Computer Networks", "Database Management Systems"] },
        ]),
      },
      {
        name: "Software and Development",
        code: "CSE-DEV",
        notes: "Year 3 web stack, engineering lifecycle & tooling starter template.",
        topics: expandTopics([
          { chapter: "Year 3 · Sem 5 · Unit 1: Web Stack", difficulty_label: "Starter Template", topics: ["HTML", "CSS", "JavaScript", "Web Development"] },
          { chapter: "Year 3 · Sem 6 · Unit 2: Engineering Lifecycle", difficulty_label: "Starter Template", topics: ["Software Engineering", "Git and GitHub", "Software Testing"] },
        ]),
      },
      {
        name: "Additional CS Electives & Theory",
        code: "CSE-ADV",
        notes: "Years 3–4 theoretical & infrastructure starter electives.",
        topics: expandTopics([
          { chapter: "Year 3 · Sem 6 · Unit 1: Theory of CS", difficulty_label: "Starter Template", topics: ["Theory of Computation", "Design and Analysis of Algorithms", "Compiler Design"] },
          { chapter: "Year 4 · Sem 7 · Unit 2: Cloud & Security", difficulty_label: "Starter Template", topics: ["Cybersecurity", "Cloud Computing", "Data Science"] },
        ]),
      },
    ],
  },

  btech_aiml: {
    code: "btech_aiml",
    name: "BTech AIML (Starter Template)",
    short_name: "BTech AIML",
    category: "college",
    session: "Flexible Starter Template (Non-Official)",
    source: "Custom starter taxonomy — NOT an official university syllabus. Upload your university PDF for exact units.",
    verification_status: "starter_template",
    disclaimer:
      "BTech AIML syllabi vary by university and regulation. This is a starter template organized by Year → Semester → Subjects → Units → Topics, NOT an official university syllabus. Upload your university syllabus PDF anytime.",
    default_subjects: ["Python & Programming Foundations", "Mathematics for AI", "Machine Learning & Deep Learning"],
    subjects: [
      {
        name: "Python & Programming Foundations",
        code: "AIML-PROG",
        notes: "Year 1 programming starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: Problem Solving & Python", difficulty_label: "Starter Template", topics: ["Python Basics & Control Flow", "Functions, Files & Modules", "Object-Oriented Python"] },
          { chapter: "Year 1 · Sem 2 · Unit 2: Data Structures in Python", difficulty_label: "Starter Template", topics: ["Arrays, Lists & Strings", "Stacks, Queues & Hashing", "NumPy & Pandas Basics"] },
        ]),
      },
      {
        name: "Mathematics for AI",
        code: "AIML-MATH",
        notes: "Years 1–2 math for machine learning starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 2 · Unit 1: Linear Algebra & Calculus", difficulty_label: "Starter Template", topics: ["Vectors, Matrices & Eigenvalues", "Multivariable Calculus & Gradients"] },
          { chapter: "Year 2 · Sem 3 · Unit 2: Probability & Optimization", difficulty_label: "Starter Template", topics: ["Probability Distributions & Bayes Theorem", "Hypothesis Testing & Statistics", "Gradient Descent & Convex Optimization"] },
        ]),
      },
      {
        name: "Core CS for AIML",
        code: "AIML-CORE",
        notes: "Year 2 core computer science starter template.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 3 · Unit 1: Algorithms", difficulty_label: "Starter Template", topics: ["Searching, Sorting & Complexity", "Trees, Heaps & Graphs", "Dynamic Programming"] },
          { chapter: "Year 2 · Sem 4 · Unit 2: Systems & Data", difficulty_label: "Starter Template", topics: ["Database Management Systems & SQL", "Operating Systems Basics", "Computer Networks Basics"] },
        ]),
      },
      {
        name: "Machine Learning & Deep Learning",
        code: "AIML-ML",
        notes: "Year 3 AI/ML core starter template.",
        topics: expandTopics([
          { chapter: "Year 3 · Sem 5 · Unit 1: Classical ML", difficulty_label: "Starter Template", topics: ["Supervised Learning (Regression & Classification)", "Decision Trees, Random Forests & SVM", "Unsupervised Learning (Clustering & PCA)", "Model Evaluation & Regularization"] },
          { chapter: "Year 3 · Sem 6 · Unit 2: Deep Learning", difficulty_label: "Starter Template", topics: ["Neural Networks & Backpropagation", "Convolutional Neural Networks (CNNs)", "Sequence Models & Transformers"] },
        ]),
      },
      {
        name: "Applied AI & MLOps",
        code: "AIML-APP",
        notes: "Year 4 applied AI starter electives.",
        topics: expandTopics([
          { chapter: "Year 4 · Sem 7 · Unit 1: NLP & Vision", difficulty_label: "Starter Template", topics: ["Natural Language Processing", "Computer Vision", "Generative AI & LLMs"] },
          { chapter: "Year 4 · Sem 8 · Unit 2: Deployment & Ethics", difficulty_label: "Starter Template", topics: ["MLOps & Model Deployment", "Responsible AI & Fairness"] },
        ]),
      },
    ],
  },

  btech_ece: {
    code: "btech_ece",
    name: "BTech ECE (Starter Template)",
    short_name: "BTech ECE",
    category: "college",
    session: "Flexible Starter Template (Non-Official)",
    source: "Custom starter taxonomy — NOT an official university syllabus. Upload your university PDF for exact units.",
    verification_status: "starter_template",
    disclaimer:
      "BTech ECE syllabi vary by university and regulation. This is a starter template organized by Year → Semester → Subjects → Units → Topics, NOT an official university syllabus. Upload your university syllabus PDF anytime.",
    default_subjects: ["Circuit Theory & Electronics", "Signals & Systems", "Communication & Microprocessors"],
    subjects: [
      {
        name: "Engineering Math & Basics (ECE)",
        code: "ECE-MATH",
        notes: "Year 1 foundation starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: Calculus & Matrices", difficulty_label: "Starter Template", topics: ["Differential & Integral Calculus", "Linear Algebra & Differential Equations"] },
          { chapter: "Year 1 · Sem 2 · Unit 2: Programming & Physics", difficulty_label: "Starter Template", topics: ["C Programming Basics", "Semiconductor Physics"] },
        ]),
      },
      {
        name: "Circuit Theory & Electronics",
        code: "ECE-CKT",
        notes: "Year 2 electronics starter template.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 3 · Unit 1: Network Analysis", difficulty_label: "Starter Template", topics: ["KCL, KVL & Network Theorems", "Transient & AC Steady-State Analysis"] },
          { chapter: "Year 2 · Sem 4 · Unit 2: Analog & Digital", difficulty_label: "Starter Template", topics: ["Diodes, BJTs & MOSFETs", "Op-Amps & Filters", "Boolean Algebra & Combinational Logic"] },
        ]),
      },
      {
        name: "Signals & Systems",
        code: "ECE-SIG",
        notes: "Years 2–3 signals & DSP starter template.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 4 · Unit 1: Continuous & Discrete", difficulty_label: "Starter Template", topics: ["LTI Systems & Convolution", "Fourier & Laplace Transforms"] },
          { chapter: "Year 3 · Sem 5 · Unit 2: DSP", difficulty_label: "Starter Template", topics: ["Sampling & Z-Transform", "FFT & Digital Filter Design"] },
        ]),
      },
      {
        name: "Communication & Microprocessors",
        code: "ECE-COM",
        notes: "Years 3–4 communication & embedded starter template.",
        topics: expandTopics([
          { chapter: "Year 3 · Sem 6 · Unit 1: Communication", difficulty_label: "Starter Template", topics: ["Analog Modulation (AM, FM)", "Digital Modulation & Noise"] },
          { chapter: "Year 4 · Sem 7 · Unit 2: VLSI & Embedded", difficulty_label: "Starter Template", topics: ["Microprocessors & Microcontrollers", "Embedded Systems & IoT", "VLSI Design Basics"] },
        ]),
      },
    ],
  },

  btech_mech: {
    code: "btech_mech",
    name: "BTech Mechanical (Starter Template)",
    short_name: "BTech Mechanical",
    category: "college",
    session: "Flexible Starter Template (Non-Official)",
    source: "Custom starter taxonomy — NOT an official university syllabus. Upload your university PDF for exact units.",
    verification_status: "starter_template",
    disclaimer:
      "BTech Mechanical syllabi vary by university and regulation. This is a starter template organized by Year → Semester → Subjects → Units → Topics, NOT an official university syllabus. Upload your university syllabus PDF anytime.",
    default_subjects: ["Engineering Mechanics & SOM", "Thermodynamics & Fluid Mechanics", "Manufacturing & Machine Design"],
    subjects: [
      {
        name: "Engineering Mechanics & SOM",
        code: "ME-MECH",
        notes: "Years 1–2 mechanics starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: Statics & Dynamics", difficulty_label: "Starter Template", topics: ["Force Systems & Equilibrium", "Friction, Trusses & Kinetics"] },
          { chapter: "Year 2 · Sem 3 · Unit 2: Strength of Materials", difficulty_label: "Starter Template", topics: ["Stress, Strain & Elastic Constants", "Shear Force & Bending Moment Diagrams", "Torsion & Columns"] },
        ]),
      },
      {
        name: "Thermodynamics & Fluid Mechanics",
        code: "ME-THERM",
        notes: "Year 2 thermal & fluids starter template.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 3 · Unit 1: Thermodynamics", difficulty_label: "Starter Template", topics: ["First & Second Laws of Thermodynamics", "Entropy & Power Cycles (Rankine, Otto, Diesel)"] },
          { chapter: "Year 2 · Sem 4 · Unit 2: Fluid & Heat Transfer", difficulty_label: "Starter Template", topics: ["Fluid Statics, Bernoulli & Pipe Flow", "Conduction, Convection & Radiation"] },
        ]),
      },
      {
        name: "Manufacturing & Machine Design",
        code: "ME-DES",
        notes: "Years 3–4 design & production starter template.",
        topics: expandTopics([
          { chapter: "Year 3 · Sem 5 · Unit 1: Manufacturing Processes", difficulty_label: "Starter Template", topics: ["Casting, Welding & Forming", "Machining & CNC Fundamentals"] },
          { chapter: "Year 3 · Sem 6 · Unit 2: Theory of Machines", difficulty_label: "Starter Template", topics: ["Mechanisms, Gears & Cams", "Design of Shafts, Bearings & Joints"] },
          { chapter: "Year 4 · Sem 7 · Unit 3: CAD/CAM & Industrial", difficulty_label: "Starter Template", topics: ["CAD/CAM & Finite Element Basics", "Operations Research & Quality Control"] },
        ]),
      },
    ],
  },

  bca: {
    code: "bca",
    name: "BCA (Starter Template)",
    short_name: "BCA",
    category: "college",
    session: "Flexible Starter Template (Non-Official)",
    source: "Custom starter taxonomy — NOT an official university syllabus. Upload your university PDF for exact units.",
    verification_status: "starter_template",
    disclaimer:
      "BCA syllabi vary by university. This is a starter template organized by Year → Semester → Subjects → Units → Topics, NOT an official university syllabus. Upload your university syllabus PDF anytime.",
    default_subjects: ["Programming & DSA (BCA)", "DBMS & Operating Systems (BCA)", "Web & Software Engineering (BCA)"],
    subjects: [
      {
        name: "Programming & DSA (BCA)",
        code: "BCA-PROG",
        notes: "Years 1–2 programming starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: C & IT Basics", difficulty_label: "Starter Template", topics: ["Computer Fundamentals", "C Programming Basics", "Arrays, Functions & Pointers"] },
          { chapter: "Year 1 · Sem 2 · Unit 2: Data Structures", difficulty_label: "Starter Template", topics: ["Linked Lists, Stacks & Queues", "Trees, Sorting & Searching"] },
          { chapter: "Year 2 · Sem 3 · Unit 3: OOP with Java/Python", difficulty_label: "Starter Template", topics: ["Object-Oriented Programming", "Exception Handling & Collections"] },
        ]),
      },
      {
        name: "DBMS & Operating Systems (BCA)",
        code: "BCA-SYS",
        notes: "Year 2 database & systems starter template.",
        topics: expandTopics([
          { chapter: "Year 2 · Sem 3 · Unit 1: DBMS", difficulty_label: "Starter Template", topics: ["ER Diagrams & Normalization", "SQL Queries & Joins"] },
          { chapter: "Year 2 · Sem 4 · Unit 2: OS & Networks", difficulty_label: "Starter Template", topics: ["Process Scheduling & Memory Management", "Computer Networks & TCP/IP"] },
        ]),
      },
      {
        name: "Web & Software Engineering (BCA)",
        code: "BCA-WEB",
        notes: "Year 3 web development & software starter template.",
        topics: expandTopics([
          { chapter: "Year 3 · Sem 5 · Unit 1: Web Stack", difficulty_label: "Starter Template", topics: ["HTML, CSS & Responsive Design", "JavaScript & Backend APIs"] },
          { chapter: "Year 3 · Sem 6 · Unit 2: SE & Cloud", difficulty_label: "Starter Template", topics: ["Software Development Life Cycle & Testing", "Cloud Basics & Cybersecurity"] },
        ]),
      },
    ],
  },

  bsc: {
    code: "bsc",
    name: "BSc (Starter Template)",
    short_name: "BSc",
    category: "college",
    session: "Flexible Starter Template (Non-Official)",
    source: "Custom starter taxonomy — NOT an official university syllabus. Upload your university PDF for exact units.",
    verification_status: "starter_template",
    disclaimer:
      "BSc syllabi vary widely by university and specialization (CS, Physics, Chemistry, Math, Life Sciences). This is a starter template organized by Year → Semester → Subjects → Units → Topics, NOT an official university syllabus. Upload your university syllabus PDF anytime.",
    default_subjects: ["Mathematics (BSc)", "Physics (BSc)", "Computer Science / Chemistry (BSc)"],
    subjects: [
      {
        name: "Mathematics (BSc)",
        code: "BSC-MAT",
        notes: "Years 1–3 mathematics starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: Calculus & Algebra", difficulty_label: "Starter Template", topics: ["Differential & Integral Calculus", "Matrices & Linear Algebra"] },
          { chapter: "Year 2 · Sem 3 · Unit 2: Analysis & DE", difficulty_label: "Starter Template", topics: ["Real Analysis", "Ordinary & Partial Differential Equations"] },
          { chapter: "Year 3 · Sem 5 · Unit 3: Abstract Algebra & Stats", difficulty_label: "Starter Template", topics: ["Group & Ring Theory", "Probability & Statistics"] },
        ]),
      },
      {
        name: "Physics (BSc)",
        code: "BSC-PHY",
        notes: "Years 1–3 physics starter template.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 1 · Unit 1: Mechanics & Waves", difficulty_label: "Starter Template", topics: ["Newtonian Mechanics & Oscillations", "Optics & Wave Motion"] },
          { chapter: "Year 2 · Sem 3 · Unit 2: EM & Thermal", difficulty_label: "Starter Template", topics: ["Electricity, Magnetism & Maxwell Equations", "Thermodynamics & Statistical Mechanics"] },
          { chapter: "Year 3 · Sem 5 · Unit 3: Quantum & Solid State", difficulty_label: "Starter Template", topics: ["Quantum Mechanics Fundamentals", "Solid State & Nuclear Physics"] },
        ]),
      },
      {
        name: "Computer Science / Chemistry (BSc)",
        code: "BSC-ELEC",
        notes: "Optional core/elective starter template — customize for your specialization.",
        topics: expandTopics([
          { chapter: "Year 1 · Sem 2 · Unit 1: Core CS Basics", difficulty_label: "Starter Template", topics: ["Python Programming", "Data Structures & SQL Basics"] },
          { chapter: "Year 2 · Sem 4 · Unit 2: Core Chemistry Basics", difficulty_label: "Starter Template", topics: ["Organic Reaction Mechanisms", "Physical Chemistry & Spectroscopy"] },
        ]),
      },
    ],
  },

  jee_main: {
    code: "jee_main",
    name: "JEE Main — Paper 1 (NTA 2025–26)",
    short_name: "JEE Main",
    category: "exam",
    session: "2025–26 (NTA Rationalized)",
    source: "https://jeemain.nta.nic.in — NTA JEE (Main) Paper 1 B.E./B.Tech Syllabus",
    verification_status: "verified_unit_structure",
    disclaimer:
      "Separate from JEE Advanced. Follows NTA's streamlined 20 Physics, 20 Chemistry, and 14 Mathematics units (drops Communication Systems, States of Matter, Surface Chemistry, Metallurgy, Polymers, Chemistry in Everyday Life, and Mathematical Reasoning). Cross-check with the latest NTA Information Bulletin.",
    default_subjects: ["Physics (JEE Main)", "Chemistry (JEE Main)", "Mathematics (JEE Main)"],
    subjects: [
      {
        name: "Physics (JEE Main)",
        code: "JEEM-PHY",
        notes: "20 NTA Units including Experimental Skills.",
        topics: expandTopics([
          { chapter: "Mechanics (Units 1–7)", difficulty_label: "JEE Main", resource_type: "numerical", topics: ["Physics and Measurement", "Kinematics", "Laws of Motion", "Work, Energy and Power", "Rotational Motion", "Gravitation", "Properties of Solids and Liquids"] },
          { chapter: "Thermal Physics & Waves (Units 8–10)", difficulty_label: "JEE Main", resource_type: "formula", topics: ["Thermodynamics", "Kinetic Theory of Gases", "Oscillations and Waves"] },
          { chapter: "Electrodynamics (Units 11–15)", difficulty_label: "JEE Main", resource_type: "numerical", topics: ["Electrostatics", "Current Electricity", "Magnetic Effects of Current and Magnetism", "Electromagnetic Induction and AC", "Electromagnetic Waves"] },
          { chapter: "Optics, Modern & Lab (Units 16–20)", difficulty_label: "JEE Main", resource_type: "pyq", topics: ["Optics (Ray & Wave)", "Dual Nature of Matter and Radiation", "Atoms and Nuclei", "Electronic Devices", "Experimental Skills"] },
        ]),
      },
      {
        name: "Chemistry (JEE Main)",
        code: "JEEM-CHM",
        notes: "20 NTA Units split across Physical, Inorganic & Organic.",
        topics: expandTopics([
          { chapter: "Physical Chemistry (Units 1–8)", difficulty_label: "JEE Main", resource_type: "numerical", topics: ["Some Basic Concepts in Chemistry", "Atomic Structure", "Chemical Bonding and Molecular Structure", "Chemical Thermodynamics", "Solutions", "Equilibrium", "Redox Reactions and Electrochemistry", "Chemical Kinetics"] },
          { chapter: "Inorganic Chemistry (Units 9–12)", difficulty_label: "JEE Main", resource_type: "concept", topics: ["Classification of Elements & Periodicity", "p-Block Elements (Groups 13–18)", "d- and f-Block Elements", "Coordination Compounds"] },
          { chapter: "Organic Chemistry & Practical (Units 13–20)", difficulty_label: "JEE Main", resource_type: "pyq", topics: ["Purification & Characterisation of Organic Compounds", "Some Basic Principles of Organic Chemistry", "Hydrocarbons", "Organic Compounds Containing Halogens", "Organic Compounds Containing Oxygen", "Organic Compounds Containing Nitrogen", "Biomolecules", "Principles Related to Practical Chemistry"] },
        ]),
      },
      {
        name: "Mathematics (JEE Main)",
        code: "JEEM-MAT",
        notes: "14 NTA Units — Practice formulas, PYQs, and timed numerical sets.",
        topics: expandTopics([
          { chapter: "Algebra & Foundations (Units 1–6)", difficulty_label: "JEE Main", resource_type: "numerical", topics: ["Sets, Relations and Functions", "Complex Numbers and Quadratic Equations", "Matrices and Determinants", "Permutations and Combinations", "Binomial Theorem", "Sequence and Series"] },
          { chapter: "Calculus (Units 7–9)", difficulty_label: "JEE Main", resource_type: "numerical", topics: ["Limit, Continuity and Differentiability", "Integral Calculus", "Differential Equations"] },
          { chapter: "Coordinate, Vectors, Stats & Trig (Units 10–14)", difficulty_label: "JEE Main", resource_type: "pyq", topics: ["Coordinate Geometry", "Three-Dimensional Geometry", "Vector Algebra", "Statistics and Probability", "Trigonometry"] },
        ]),
      },
    ],
  },

  jee_advanced: {
    code: "jee_advanced",
    name: "JEE Advanced (IIT JAB 2025–26)",
    short_name: "JEE Advanced",
    category: "exam",
    session: "2025–26 (IIT JAB Syllabus)",
    source: "https://jeeadv.ac.in — JEE (Advanced) Official Syllabus",
    verification_status: "verified_unit_structure",
    disclaimer:
      "Separate from JEE Main. Preserves JEE Advanced-specific topics (such as Thermal Physics depth, Rigid Body Rolling, Surface Chemistry, Metallurgy, Qualitative Analysis, Polymers, and Chemistry in Everyday Life). Always cross-check the hosting IIT brochure.",
    default_subjects: ["Physics (JEE Advanced)", "Chemistry (JEE Advanced)", "Mathematics (JEE Advanced)"],
    subjects: [
      {
        name: "Physics (JEE Advanced)",
        code: "JEEA-PHY",
        notes: "Analytical multi-concept problem solving & experimental errors.",
        topics: expandTopics([
          { chapter: "General Physics & Mechanics", difficulty_label: "JEE Advanced", resource_type: "numerical", topics: ["Units, Dimensions & Experimental Error Analysis", "Kinematics & Projectile Motion", "Newton's Laws, Friction & Circular Motion", "Work, Energy, Momentum & Centre of Mass", "Rigid Body Dynamics & Rolling", "SHM, Damped/Forced Oscillations & Waves"] },
          { chapter: "Thermal Physics", difficulty_label: "JEE Advanced", resource_type: "numerical", topics: ["Thermal Expansion, Calorimetry & Heat Transfer", "Thermodynamics & Kinetic Theory of Gases"] },
          { chapter: "Electricity & Magnetism", difficulty_label: "JEE Advanced", resource_type: "numerical", topics: ["Electrostatics, Gauss's Law & Capacitors", "Current Electricity & Circuits", "Magnetism, Biot-Savart & Ampere's Law", "EMI, Alternating Currents & EM Waves"] },
          { chapter: "Optics & Modern Physics", difficulty_label: "JEE Advanced", resource_type: "pyq", topics: ["Ray Optics & Wave Optics (YDSE, Diffraction)", "Modern Physics, Bohr Model, X-rays & Nuclear Physics"] },
        ]),
      },
      {
        name: "Chemistry (JEE Advanced)",
        code: "JEEA-CHM",
        notes: "Includes Advanced-only topics distinct from JEE Main.",
        topics: expandTopics([
          { chapter: "Physical Chemistry (Advanced)", difficulty_label: "JEE Advanced", resource_type: "numerical", topics: ["General Topics, Mole Concept & Stoichiometry", "Gaseous & Liquid States (van der Waals)", "Atomic Structure & Quantum Numbers", "Chemical Bonding & MOT", "Thermodynamics, Hess's Law & Gibbs Energy", "Chemical & Ionic Equilibrium (Buffers, Ksp)", "Electrochemistry & Chemical Kinetics", "Surface Chemistry"] },
          { chapter: "Inorganic Chemistry (Advanced)", difficulty_label: "JEE Advanced", resource_type: "concept", topics: ["Periodic Properties & Hydrogen", "s-, p-, d- & f-Block Elements", "Isolation / Metallurgy Principles", "Coordination Compounds & Organometallics", "Qualitative Analysis of Inorganic Salts"] },
          { chapter: "Organic Chemistry (Advanced)", difficulty_label: "JEE Advanced", resource_type: "pyq", topics: ["Electronic Effects, Stereochemistry & Intermediates", "Hydrocarbons & Aromatic Chemistry", "Halides, Alcohols, Ethers, Carbonyls & Acids", "Amines, Biomolecules, Polymers & Everyday Chemistry"] },
        ]),
      },
      {
        name: "Mathematics (JEE Advanced)",
        code: "JEEA-MAT",
        notes: "Multi-concept proofs, calculus rigor & probability.",
        topics: expandTopics([
          { chapter: "Algebra (Advanced)", difficulty_label: "JEE Advanced", resource_type: "numerical", topics: ["Complex Numbers & Quadratic Equations", "Progressions (AP/GP/HP) & Logarithms", "Permutations, Combinations & Binomial Theorem", "Matrices, Determinants & Linear Systems", "Probability & Bayes' Theorem"] },
          { chapter: "Calculus (Advanced)", difficulty_label: "JEE Advanced", resource_type: "numerical", topics: ["Sets, Relations & Functions", "Limits, Continuity & Differentiability", "Applications of Derivatives", "Indefinite, Definite Integrals & Areas", "Differential Equations"] },
          { chapter: "Geometry, Vectors & Statistics", difficulty_label: "JEE Advanced", resource_type: "pyq", topics: ["Straight Lines, Circles & Conic Sections", "Vectors & 3D Geometry (Lines & Planes)", "Trigonometry & Properties of Triangles", "Statistics (Variance & Standard Deviation)"] },
        ]),
      },
    ],
  },

  neet_ug: {
    code: "neet_ug",
    name: "NEET (UG) (NMC 2025–26)",
    short_name: "NEET (UG)",
    category: "exam",
    session: "2025–26 (NMC UGMEB)",
    source: "https://www.nmc.org.in & https://neet.nta.nic.in — Official NEET (UG) Syllabus",
    verification_status: "verified_unit_structure",
    disclaimer:
      "Follows the NMC UGMEB 50-unit framework (20 Physics, 20 Chemistry, 10 Biology split across Botany & Zoology), distinct from CBSE board descriptive exams. Emphasizes NCERT revision, Assertion–Reason MCQs, and timed mock tests.",
    default_subjects: ["Physics (NEET)", "Chemistry (NEET)", "Botany (NEET)", "Zoology (NEET)"],
    subjects: [
      {
        name: "Physics (NEET)",
        code: "NEET-PHY",
        notes: "20 NMC Units — Formula revision & numerical MCQ speed.",
        topics: expandTopics([
          { chapter: "Mechanics (Units 1–7)", difficulty_label: "NCERT + PYQ", resource_type: "formula", topics: ["Physics and Measurement", "Kinematics", "Laws of Motion", "Work, Energy and Power", "Rotational Motion", "Gravitation", "Properties of Solids and Liquids"] },
          { chapter: "Thermal & Waves (Units 8–10)", difficulty_label: "NCERT + PYQ", resource_type: "formula", topics: ["Thermodynamics", "Kinetic Theory of Gases", "Oscillations and Waves"] },
          { chapter: "Electrodynamics (Units 11–15)", difficulty_label: "NCERT + PYQ", resource_type: "numerical", topics: ["Electrostatics", "Current Electricity", "Magnetic Effects of Current and Magnetism", "Electromagnetic Induction and AC", "Electromagnetic Waves"] },
          { chapter: "Optics, Modern & Lab (Units 16–20)", difficulty_label: "NCERT + PYQ", resource_type: "pyq", topics: ["Optics", "Dual Nature of Matter and Radiation", "Atoms and Nuclei", "Electronic Devices", "Experimental Skills"] },
        ]),
      },
      {
        name: "Chemistry (NEET)",
        code: "NEET-CHM",
        notes: "20 NMC Units across Physical, Inorganic & Organic Chemistry.",
        topics: expandTopics([
          { chapter: "Physical Chemistry (Units 1–8)", difficulty_label: "NCERT + PYQ", resource_type: "numerical", topics: ["Some Basic Concepts in Chemistry", "Atomic Structure", "Chemical Bonding and Molecular Structure", "Chemical Thermodynamics", "Solutions", "Equilibrium", "Redox Reactions and Electrochemistry", "Chemical Kinetics"] },
          { chapter: "Inorganic Chemistry (Units 9–12)", difficulty_label: "NCERT + PYQ", resource_type: "ncert", topics: ["Classification of Elements & Periodicity", "p-Block Elements", "d- and f-Block Elements", "Coordination Compounds"] },
          { chapter: "Organic Chemistry & Practical (Units 13–20)", difficulty_label: "NCERT + PYQ", resource_type: "pyq", topics: ["Purification & Characterization", "Some Basic Principles of Organic Chemistry", "Hydrocarbons", "Organic Compounds Containing Halogens", "Organic Compounds Containing Oxygen", "Organic Compounds Containing Nitrogen", "Biomolecules", "Principles Related to Practical Chemistry"] },
        ]),
      },
      {
        name: "Botany (NEET)",
        code: "NEET-BOT",
        notes: "NMC Biology Botany units — NCERT line-by-line & Assertion–Reason practice.",
        topics: expandTopics([
          { chapter: "Unit 1 & 2: Diversity & Plant Structure", difficulty_label: "NCERT", resource_type: "ncert", topics: ["Living World & Biological Classification", "Plant Kingdom", "Morphology & Anatomy of Flowering Plants"] },
          { chapter: "Unit 3 & 4: Cell & Plant Physiology", difficulty_label: "NCERT", resource_type: "ncert", topics: ["Cell Structure, Biomolecules & Cell Division", "Photosynthesis in Higher Plants", "Respiration & Plant Growth Regulators"] },
          { chapter: "Unit 6–10: Reproduction, Genetics & Ecology", difficulty_label: "NCERT + PYQ", resource_type: "pyq", topics: ["Sexual Reproduction in Flowering Plants", "Molecular Genetics & Inheritance", "Microbes in Human Welfare", "Organisms, Populations, Ecosystem & Biodiversity"] },
        ]),
      },
      {
        name: "Zoology (NEET)",
        code: "NEET-ZOO",
        notes: "NMC Biology Zoology units — Human Physiology, Health, Biotech & Evolution.",
        topics: expandTopics([
          { chapter: "Unit 1 & 2: Animal Diversity & Tissues", difficulty_label: "NCERT", resource_type: "ncert", topics: ["Animal Kingdom", "Structural Organisation in Animals"] },
          { chapter: "Unit 5: Human Physiology", difficulty_label: "NCERT + PYQ", resource_type: "ncert", topics: ["Breathing & Exchange of Gases", "Body Fluids & Circulation", "Excretory Products & Elimination", "Locomotion & Movement", "Neural & Chemical Coordination"] },
          { chapter: "Unit 6–9: Reproduction, Evolution, Health & Biotech", difficulty_label: "NCERT + PYQ", resource_type: "pyq", topics: ["Human Reproduction & Reproductive Health", "Evolution", "Human Health and Disease", "Biotechnology: Principles & Applications"] },
        ]),
      },
    ],
  },
};

export const TRACK_LIST = Object.values(SYLLABUS_TRACKS);

export function getTrackDefinition(code) {
  if (!code || typeof code !== "string") return null;
  return SYLLABUS_TRACKS[code.trim().toLowerCase()] || null;
}

export function listCatalogSummary() {
  return TRACK_LIST.map((t) => ({
    code: t.code,
    name: t.name,
    short_name: t.short_name,
    category: t.category,
    session: t.session,
    source: t.source,
    verification_status: t.verification_status,
    disclaimer: t.disclaimer,
    default_subjects: t.default_subjects,
    subject_count: t.subjects.length,
    topic_count: t.subjects.reduce((sum, s) => sum + s.topics.length, 0),
    subjects: t.subjects.map((s) => ({
      name: s.name,
      code: s.code,
      topic_count: s.topics.length,
    })),
  }));
}
