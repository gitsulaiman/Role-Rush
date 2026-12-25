const { PDFParse } = require('pdf-parse');
const mammoth = require('mammoth');
const { validateExternalUrl } = require('../utils/urlValidator');

const ALLOWED_PDF_MIMES = new Set(['application/pdf']);
const ALLOWED_DOCX_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const INDIAN_CITIES = [
  ['bengaluru', 'Bengaluru'],
  ['bangalore', 'Bengaluru'],
  ['hyderabad', 'Hyderabad'],
  ['pune', 'Pune'],
  ['delhi ncr', 'Delhi NCR'],
  ['new delhi', 'Delhi NCR'],
  ['gurugram', 'Delhi NCR'],
  ['gurgaon', 'Delhi NCR'],
  ['noida', 'Delhi NCR'],
  ['delhi', 'Delhi NCR'],
  ['mumbai', 'Mumbai'],
  ['chennai', 'Chennai'],
  ['lucknow', 'Lucknow'],
  ['kolkata', 'Kolkata'],
  ['ahmedabad', 'Ahmedabad'],
  ['jaipur', 'Jaipur'],
  ['chandigarh', 'Chandigarh'],
  ['kochi', 'Kochi'],
  ['indore', 'Indore'],
  ['remote - india', 'Remote - India'],
];

const KNOWN_SKILLS = [
  'JavaScript',
  'TypeScript',
  'React',
  'Next.js',
  'Redux',
  'Vue.js',
  'Angular',
  'HTML',
  'CSS',
  'Tailwind CSS',
  'Node.js',
  'Express',
  'NestJS',
  'MongoDB',
  'Mongoose',
  'PostgreSQL',
  'MySQL',
  'SQL',
  'Redis',
  'GraphQL',
  'REST API',
  'Python',
  'Django',
  'Flask',
  'FastAPI',
  'Java',
  'Spring Boot',
  'C++',
  'C#',
  'Go',
  'Rust',
  'Docker',
  'Kubernetes',
  'AWS',
  'Azure',
  'GCP',
  'Git',
  'Linux',
  'CI/CD',
  'Playwright',
  'Puppeteer',
  'Jest',
  'Vitest',
  'Firebase',
  'Prisma',
  'TensorFlow',
  'PyTorch',
  'Machine Learning',
  'Data Structures',
  'Algorithms',
  'System Design',
  'Microservices',
  'Figma',
];

function sanitizeExtractedText(raw) {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 8000);
}

function validateFileBuffer(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    const err = new Error('Please upload a non-empty PDF or DOCX resume.');
    err.statusCode = 400;
    throw err;
  }
  const nameLower = (file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (ALLOWED_PDF_MIMES.has(mime) || nameLower.endsWith('.pdf')) {
    const header = file.buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      const err = new Error('Invalid PDF file signature.');
      err.statusCode = 400;
      throw err;
    }
    return 'pdf';
  }

  if (ALLOWED_DOCX_MIMES.has(mime) || nameLower.endsWith('.docx')) {
    // DOCX files are ZIP archives starting with PK\x03\x04
    const isZip =
      file.buffer.length >= 4 &&
      file.buffer[0] === 0x50 &&
      file.buffer[1] === 0x4b &&
      file.buffer[2] === 0x03 &&
      file.buffer[3] === 0x04;
    if (!isZip) {
      const err = new Error('Invalid DOCX file signature.');
      err.statusCode = 400;
      throw err;
    }
    return 'docx';
  }

  const err = new Error('Unsupported file type. Only PDF and DOCX files are allowed.');
  err.statusCode = 400;
  throw err;
}

async function extractRawText(buffer, kind) {
  if (kind === 'pdf') {
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      return result?.text || '';
    } finally {
      await parser.destroy().catch(() => {});
    }
  }
  const result = await mammoth.extractRawText({ buffer });
  return result?.value || '';
}

function normalizeIndianPhone(text) {
  const match = text.match(/(?:\+91[\s-]?|91[\s-]?|0)?([6-9]\d{9})\b/);
  return match ? `+91 ${match[1]}` : '';
}

function extractSafeUrl(text, pattern) {
  const match = text.match(pattern);
  if (!match) return '';
  let candidate = match[0].trim().replace(/[),.;]+$/, '');
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    return validateExternalUrl(candidate);
  } catch {
    return '';
  }
}

function extractCity(text) {
  const lower = text.toLowerCase();
  for (const [needle, canonical] of INDIAN_CITIES) {
    const regex = new RegExp(`\\b${needle.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(lower)) return canonical;
  }
  return '';
}

function extractName(lines) {
  const skipPattern = /(@|http|www\.|linkedin|github|\+?\d[\d\s-]{7,}|resume|curriculum|vitae|summary|profile|objective|skills|education|experience|projects)/i;
  for (const line of lines.slice(0, 8)) {
    const cleaned = line.replace(/[|•·]/g, ' ').trim();
    if (cleaned.length < 3 || cleaned.length > 60) continue;
    if (skipPattern.test(cleaned)) continue;
    if (/^[A-Za-z][A-Za-z\s.'-]{2,50}$/.test(cleaned)) {
      return cleaned;
    }
  }
  return '';
}

function extractSkills(text) {
  const found = [];
  const lower = text.toLowerCase();
  for (const skill of KNOWN_SKILLS) {
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (pattern.test(lower)) {
      found.push(skill);
    }
  }
  return Array.from(new Set(found)).slice(0, 35);
}

function extractSection(lines, headingRegex, stopRegex, maxChars) {
  const startIdx = lines.findIndex((l) => headingRegex.test(l.trim()));
  if (startIdx === -1) return '';
  const collected = [];
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    if (stopRegex.test(line) && line.length < 40) break;
    collected.push(line);
    if (collected.join('\n').length >= maxChars) break;
  }
  return collected.join('\n').slice(0, maxChars).trim();
}

function extractEducation(lines) {
  const section = extractSection(
    lines,
    /^(education|academic|qualifications)\b/i,
    /^(experience|work|projects|skills|certifications|achievements|publications|interests)\b/i,
    1800
  );
  if (section) return section;

  const degreeLines = lines.filter((l) =>
    /\b(b\.?tech|b\.?e\.?|m\.?tech|bca|mca|b\.?sc|m\.?sc|bachelor|master|university|institute of technology|iit|nit|iiit)\b/i.test(l)
  );
  return degreeLines.slice(0, 5).join('\n').slice(0, 1800);
}

function extractProjectsOrExperience(lines) {
  const exp = extractSection(
    lines,
    /^(work\s+experience|professional\s+experience|experience|internships?)\b/i,
    /^(education|projects|skills|certifications|achievements|publications|interests)\b/i,
    2500
  );
  const proj = extractSection(
    lines,
    /^(projects?|personal\s+projects?|key\s+projects?)\b/i,
    /^(education|experience|skills|certifications|achievements|publications|interests)\b/i,
    2000
  );
  const parts = [];
  if (exp) parts.push(`Experience:\n${exp}`);
  if (proj) parts.push(`Projects:\n${proj}`);
  return parts.join('\n\n').slice(0, 4500);
}

async function analyzeResumeFile(file) {
  const kind = validateFileBuffer(file);
  const rawText = await extractRawText(file.buffer, kind);
  const resumeText = sanitizeExtractedText(rawText);

  if (!resumeText) {
    const err = new Error('Could not extract readable text from this file. Try a text-based PDF or DOCX.');
    err.statusCode = 400;
    throw err;
  }

  const lines = resumeText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const emailMatch = resumeText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);

  return {
    fullName: extractName(lines),
    email: emailMatch ? emailMatch[0].toLowerCase() : '',
    phone: normalizeIndianPhone(resumeText),
    location: extractCity(resumeText),
    linkedinUrl: extractSafeUrl(
      resumeText,
      /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?/i
    ),
    githubUrl: extractSafeUrl(
      resumeText,
      /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/i
    ),
    skills: extractSkills(resumeText),
    education: extractEducation(lines),
    projectsOrExperience: extractProjectsOrExperience(lines),
    resumeText,
  };
}

module.exports = { analyzeResumeFile, sanitizeExtractedText, normalizeIndianPhone };
