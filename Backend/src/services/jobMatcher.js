const Application = require('../models/Application');
const { enforceUserApplicationCap, MAX_DESCRIPTION_CHARS } = require('../models/Application');
const AutomationProfile = require('../models/AutomationProfile');
const ApplicantVault = require('../models/ApplicantVault');
const Notification = require('../models/Notification');
const { MAX_NOTIFICATIONS_PER_USER } = require('../models/Notification');
const User = require('../models/User');
const { ENV } = require('../config/env');
const { fetchJobsForProfile } = require('./jobFetcher');
const { dispatchNotification, enforceUserNotificationCap } = require('./notificationDispatcher');
const { emitNotification } = require('./notificationEvents');

function buildTailoredPitch(job, profile, vault) {
  const skills = Array.from(
    new Set([
      ...(vault?.skills || []),
      ...(profile?.requiredSkills || []),
    ].filter(Boolean))
  ).slice(0, 5);
  const skillText = skills.length > 0 ? skills.join(', ') : 'full-stack software development';
  const expText = vault?.yearsOfExperience ? ` with ${vault.yearsOfExperience}+ yrs of experience` : '';
  const line1 = `Hi ${job.company} Hiring Team, I am a ${job.role} applicant${expText} skilled in ${skillText}.`;
  const line2 = `I would love to contribute to ${job.company}${job.location ? ` (${job.location})` : ''} and have attached my profile/resume for review.`;
  return `${line1}\n${line2}`.slice(0, 950);
}

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((t) => t.length >= 2);
}

/**
 * Deterministic scoring engine (0-100) evaluating title, required/excluded skills,
 * resume keyword alignment, and location/remote preferences.
 */
function scoreJobDeterministic(job, profile, vault) {
  const reasons = [];
  const haystack = `${job.role} ${job.description} ${job.location}`.toLowerCase();
  const roleLower = (job.role || '').toLowerCase();

  // 1. Excluded skills check (hard filter)
  const excluded = (profile.excludedSkills || []).map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const bad of excluded) {
    if (haystack.includes(bad)) {
      return {
        score: 0,
        disqualified: true,
        reasons: [`Excluded skill/keyword found: "${bad}"`],
      };
    }
  }

  // 2. Remote preference hard filter
  if (profile.remotePreference === 'remote_only' && !job.remote && !/remote/i.test(job.location)) {
    return {
      score: 15,
      disqualified: true,
      reasons: ['Role is not marked remote (remote-only preference active).'],
    };
  }

  let score = 0;

  // 3. Target Job Title match (up to 40 pts)
  const targetTitles = (profile.targetJobTitles || []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (targetTitles.length === 0) {
    score += 25;
  } else {
    let bestTitleScore = 0;
    let bestTitle = '';
    for (const target of targetTitles) {
      if (roleLower.includes(target)) {
        bestTitleScore = 40;
        bestTitle = target;
        break;
      }
      const targetTokens = tokenize(target);
      const roleTokens = new Set(tokenize(roleLower));
      const overlap = targetTokens.filter((t) => roleTokens.has(t)).length;
      if (targetTokens.length > 0 && overlap > 0) {
        const partial = Math.round((overlap / targetTokens.length) * 34);
        if (partial > bestTitleScore) {
          bestTitleScore = partial;
          bestTitle = target;
        }
      }
    }
    score += bestTitleScore;
    if (bestTitleScore >= 20 && bestTitle) {
      reasons.push(`Title aligns with "${bestTitle}"`);
    }
  }

  // 4. Required skills + Resume keyword overlap (up to 35 pts)
  const reqSkills = (profile.requiredSkills || []).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (reqSkills.length === 0) {
    score += 20;
  } else {
    const matchedSkills = reqSkills.filter((skill) => haystack.includes(skill));
    const ratio = matchedSkills.length / reqSkills.length;
    score += Math.round(ratio * 30);
    if (matchedSkills.length > 0) {
      reasons.push(`Skills matched: ${matchedSkills.slice(0, 5).join(', ')}`);
    }
  }

  const resumeCorpus = `${vault?.resumeText || ''} ${(vault?.skills || []).join(' ')}`.trim();
  if (resumeCorpus) {
    const resumeTokens = new Set(tokenize(resumeCorpus));
    const jobTokens = Array.from(new Set(tokenize(job.description)));
    const overlapCount = jobTokens.filter((t) => t.length >= 4 && resumeTokens.has(t)).length;
    const resumeBonus = Math.min(5, Math.floor(overlapCount / 3));
    score += resumeBonus;
    if (resumeBonus >= 3) {
      reasons.push('Strong resume keyword alignment');
    }
  }

  // 5. Location & remote preference (up to 25 pts)
  const prefLocs = (profile.preferredLocations || []).map((l) => l.trim().toLowerCase()).filter(Boolean);
  if (profile.remotePreference === 'remote_only' && (job.remote || /remote/i.test(job.location))) {
    score += 25;
    reasons.push('Remote position');
  } else if (prefLocs.length > 0) {
    const locLower = (job.location || '').toLowerCase();
    const matchedLoc = prefLocs.find((l) => locLower.includes(l) || (l === 'remote' && job.remote));
    if (matchedLoc) {
      score += 25;
      reasons.push(`Location matches "${matchedLoc}"`);
    } else if (job.remote && profile.remotePreference === 'any') {
      score += 18;
      reasons.push('Remote-friendly');
    } else {
      score += 5;
    }
  } else {
    score += job.remote ? 22 : 18;
  }

  const finalScore = Math.max(0, Math.min(100, score));
  return { score: finalScore, disqualified: false, reasons };
}

/**
 * Optional LLM refinement when OPENAI_API_KEY is configured, falling back to deterministic score.
 */
async function refineScoreWithLLM(job, profile, vault, deterministicResult) {
  if (!ENV.OPENAI_API_KEY || deterministicResult.disqualified) {
    return deterministicResult;
  }
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ENV.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Score candidate-job fit from 0 to 100. Return JSON {"score": number, "reason": string}.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              targetTitles: profile.targetJobTitles,
              requiredSkills: profile.requiredSkills,
              resumeExcerpt: (vault?.resumeText || '').slice(0, 1500),
              job: { role: job.role, company: job.company, location: job.location, description: job.description.slice(0, 1500) },
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return deterministicResult;
    const data = await res.json();
    const parsed = JSON.parse(data?.choices?.[0]?.message?.content || '{}');
    if (typeof parsed.score === 'number' && parsed.score >= 0 && parsed.score <= 100) {
      const blended = Math.round(deterministicResult.score * 0.6 + parsed.score * 0.4);
      const reasons = parsed.reason
        ? [...deterministicResult.reasons, String(parsed.reason).slice(0, 160)]
        : deterministicResult.reasons;
      return { score: blended, disqualified: false, reasons };
    }
  } catch {
    // Graceful fallback to deterministic score
  }
  return deterministicResult;
}

/**
 * Runs discovery + deduplication + scoring + queueing for a single user.
 */
async function runMatchingForUser(userId) {
  const [profile, vault, user] = await Promise.all([
    AutomationProfile.findOne({ userId }),
    ApplicantVault.findOne({ userId }),
    User.findById(userId).select('email name'),
  ]);

  if (!profile) {
    const err = new Error('Please configure your automation profile first.');
    err.statusCode = 400;
    throw err;
  }

  // Load existing jobUrls for this user (lean) to filter out duplicates before scoring
  const [fetchedJobs, existingApps] = await Promise.all([
    fetchJobsForProfile(profile),
    Application.find({
      user: userId,
      jobUrl: { $type: 'string', $ne: '' },
    })
      .select('jobUrl')
      .lean(),
  ]);
  const existingUrlSet = new Set(existingApps.map((a) => a.jobUrl.trim().toLowerCase()));

  let duplicatesSkipped = 0;
  const freshCandidates = [];
  for (const job of fetchedJobs) {
    const normalizedUrl = job.jobUrl.trim().toLowerCase();
    if (existingUrlSet.has(normalizedUrl)) {
      duplicatesSkipped += 1;
      continue;
    }
    existingUrlSet.add(normalizedUrl);
    const det = scoreJobDeterministic(job, profile, vault);
    if (!det.disqualified && (det.score >= profile.minMatchScore || ENV.OPENAI_API_KEY)) {
      freshCandidates.push({ job, det });
    }
  }

  // Run optional LLM refinement concurrently in small batches of 5
  const scoredCandidates = [];
  const LLM_CONCURRENCY = 5;
  for (let i = 0; i < freshCandidates.length; i += LLM_CONCURRENCY) {
    const batch = freshCandidates.slice(i, i + LLM_CONCURRENCY);
    const settled = await Promise.all(
      batch.map(async ({ job, det }) => {
        const scored = await refineScoreWithLLM(job, profile, vault, det);
        return { job, scored };
      })
    );
    for (const item of settled) {
      if (!item.scored.disqualified && item.scored.score >= profile.minMatchScore) {
        scoredCandidates.push(item);
      }
    }
  }

  const toInsert = scoredCandidates.map(({ job, scored }) => {
    const isHandoff = job.applyType === 'portal_handoff';
    const coverNote = isHandoff ? buildTailoredPitch(job, profile, vault) : '';
    return {
      user: userId,
      company: job.company,
      role: job.role,
      status: 'Saved',
      appliedOn: new Date(),
      notes: scored.reasons.join(' • '),
      jobUrl: job.jobUrl,
      externalId: job.externalId,
      provider: job.provider,
      sourcePlatform: job.sourcePlatform || 'Direct',
      applyType: job.applyType || 'portal_handoff',
      coverNote,
      location: job.location,
      remote: job.remote,
      description: String(job.description || '').slice(0, MAX_DESCRIPTION_CHARS),
      matchScore: scored.score,
      matchReasons: scored.reasons,
      applicationSource: 'auto',
      automationStatus: isHandoff ? 'ready_for_handoff' : 'queued',
    };
  });

  let createdMatches = [];
  if (toInsert.length > 0) {
    try {
      createdMatches = await Application.insertMany(toInsert, { ordered: false });
    } catch (err) {
      if (err?.code === 11000 || Array.isArray(err?.insertedDocs)) {
        createdMatches = err.insertedDocs || [];
        duplicatesSkipped += Math.max(0, toInsert.length - createdMatches.length);
      } else {
        throw err;
      }
    }
  }

  const prefs = profile.notificationPreferences || {};
  if (createdMatches.length > 0 && prefs.onMatched !== false) {
    if (prefs.inApp !== false) {
      const notifPayloads = createdMatches.slice(0, MAX_NOTIFICATIONS_PER_USER).map((appDoc) => ({
        userId,
        type: 'matched',
        jobId: appDoc._id,
        title: `New ${appDoc.matchScore}% Match: ${appDoc.role}`,
        message: `${appDoc.company} (${appDoc.location || 'Location flexible'}) matched your profile (${appDoc.matchScore}%).`,
        actionUrl: appDoc.jobUrl,
        isRead: false,
      }));
      const insertedNotifs = await Notification.insertMany(notifPayloads, { ordered: false }).catch(() => []);
      for (const n of insertedNotifs) {
        emitNotification(userId, n.toObject ? n.toObject() : n);
      }
      await enforceUserNotificationCap(userId, MAX_NOTIFICATIONS_PER_USER).catch(() => {});
    }

    // Send a single email digest/alert for the top match if email alerts are enabled
    if (prefs.email === true && user?.email) {
      const top = createdMatches[0];
      await dispatchNotification({
        userId,
        type: 'matched',
        jobId: top._id,
        title: `${createdMatches.length} New Job Match${createdMatches.length > 1 ? 'es' : ''}: ${top.role}`,
        message: `${top.company} (${top.matchScore}% match)${createdMatches.length > 1 ? ` and ${createdMatches.length - 1} more.` : '.'}`,
        actionUrl: top.jobUrl,
        userEmail: user.email,
        preferences: { ...prefs, inApp: false },
      }).catch(() => {});
    }
  }

  profile.lastMatchedAt = new Date();
  await Promise.all([enforceUserApplicationCap(userId), profile.save()]);

  return {
    fetchedCount: fetchedJobs.length,
    duplicatesSkipped,
    matchedCount: createdMatches.length,
    matches: createdMatches,
  };
}

module.exports = { scoreJobDeterministic, runMatchingForUser };
