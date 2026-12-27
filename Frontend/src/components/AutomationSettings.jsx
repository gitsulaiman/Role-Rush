import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LegalModal } from '@/components/LegalModal';
import { DeleteAccountModal } from '@/components/DeleteAccountModal';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';
import { apiRequest, apiUpload } from '@/lib/api';

const INDIAN_CITIES = [
  'Bengaluru',
  'Hyderabad',
  'Pune',
  'Delhi NCR',
  'Mumbai',
  'Chennai',
  'Lucknow',
  'Remote - India',
];

const PROVIDERS = [
  { key: 'greenhouse', label: 'Greenhouse (Indian Startups)' },
  { key: 'lever', label: 'Lever (Indian Startups)' },
  { key: 'ashby', label: 'Ashby Boards' },
  { key: 'remotive', label: 'Remotive (Live Public)' },
  { key: 'arbeitnow', label: 'Arbeitnow (Live Public)' },
  { key: 'jsearch', label: 'JSearch India (Naukri/LinkedIn)' },
  { key: 'serpapi', label: 'SerpApi Google Jobs India' },
  { key: 'adzuna', label: 'Adzuna India' },
];

const isVaultComplete = (v) =>
  Boolean(
    v?.consentAccepted &&
      String(v?.fullName || '').trim() &&
      String(v?.phone || '').trim() &&
      Array.isArray(v?.skills) &&
      v.skills.length > 0
  );

const splitCsv = (str) =>
  String(str || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const joinCsv = (arr) => (Array.isArray(arr) ? arr.join(', ') : '');

const isValidIndianPhone = (val) => {
  const trimmed = String(val || '').trim();
  if (!trimmed) return true;
  return /^(\+91[\s-]?)?[6-9]\d{9}$/.test(trimmed);
};

export function AutomationSettings({
  token,
  user,
  onUserUpdated,
  onAuthError,
  onDataUpdated,
  onNotify,
  onAccountDeleted,
  onOpenDeleteAccount,
}) {
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingVault, setSavingVault] = useState(false);
  const [analyzingResume, setAnalyzingResume] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [extractedBanner, setExtractedBanner] = useState(false);
  const [runningAction, setRunningAction] = useState('');
  const [remainingToday, setRemainingToday] = useState(10);
  const [newSkill, setNewSkill] = useState('');
  const [vaultConsentChecked, setVaultConsentChecked] = useState(false);
  const [profileOpen, setProfileOpen] = useState(true);
  const [sourcesStatus, setSourcesStatus] = useState({
    jsearch: true,
    adzuna: true,
    serpapi: true,
    atsBoards: true,
    greenhouse: true,
    lever: true,
    ashby: true,
    remotive: true,
    arbeitnow: true,
    autoApplyWorker: true,
  });
  const [revokingConsent, setRevokingConsent] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState(null);
  const fileInputRef = useRef(null);

  const [profile, setProfile] = useState({
    enabled: false,
    targetJobTitles: '',
    requiredSkills: '',
    excludedSkills: '',
    preferredLocations: '',
    country: 'in',
    remotePreference: 'any',
    minMatchScore: 70,
    autoApplyMode: 'review_queue',
    dailyApplicationCap: 10,
    enabledProviders: ['greenhouse', 'lever', 'ashby', 'remotive', 'arbeitnow', 'jsearch', 'serpapi', 'adzuna'],
    greenhouseBoards: '',
    leverSites: '',
    ashbyBoards: '',
    notificationPreferences: {
      inApp: true,
      email: false,
      onMatched: true,
      onAutoApplied: true,
      onManualActionRequired: true,
    },
  });

  const [vault, setVault] = useState({
    fullName: '',
    email: '',
    phone: '',
    location: '',
    resumeText: '',
    resumeFileUrl: '',
    portfolioUrl: '',
    linkedinUrl: '',
    githubUrl: '',
    workAuthorization: '',
    yearsOfExperience: 0,
    skills: [],
    education: '',
    projectsOrExperience: '',
    screeningAnswers: [],
    sessionTokens: '',
    hasSessionTokens: false,
    sessionTokensMasked: '',
    consentAccepted: false,
    consentVersion: 'v1.0',
    consentTimestamp: null,
  });

  const onAuthErrorRef = useRef(onAuthError);
  const onNotifyRef = useRef(onNotify);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
    onNotifyRef.current = onNotify;
  }, [onAuthError, onNotify]);

  const notify = (type, text) => {
    onNotifyRef.current?.(type, text);
  };

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [profRes, vaultRes, statusRes] = await Promise.all([
          apiRequest('/api/automation/profile', {
            token,
            cache: true,
            onAuthError: () => onAuthErrorRef.current?.(),
          }),
          apiRequest('/api/automation/vault', {
            token,
            cache: true,
            onAuthError: () => onAuthErrorRef.current?.(),
          }),
          apiRequest('/api/automation/sources-status', {
            token,
            cache: true,
            ttlMs: 300000,
            onAuthError: () => onAuthErrorRef.current?.(),
          }).catch(() => ({ sources: null })),
        ]);
        if (!active) return;

        if (statusRes?.sources) {
          setSourcesStatus((prev) => ({ ...prev, ...statusRes.sources }));
        }

        const p = profRes.profile;
        setRemainingToday(profRes.remainingToday ?? p.dailyApplicationCap);
        setProfile({
          enabled: Boolean(p.enabled),
          targetJobTitles: joinCsv(p.targetJobTitles),
          requiredSkills: joinCsv(p.requiredSkills),
          excludedSkills: joinCsv(p.excludedSkills),
          preferredLocations: joinCsv(p.preferredLocations),
          country: p.country || 'in',
          remotePreference: p.remotePreference || 'any',
          minMatchScore: p.minMatchScore ?? 70,
          autoApplyMode: p.autoApplyMode || 'review_queue',
          dailyApplicationCap: p.dailyApplicationCap ?? 10,
          enabledProviders: p.enabledProviders?.length
            ? p.enabledProviders.filter((k) => k !== 'mock')
            : ['greenhouse', 'lever', 'ashby', 'remotive', 'arbeitnow'],
          greenhouseBoards: joinCsv(p.greenhouseBoards),
          leverSites: joinCsv(p.leverSites),
          ashbyBoards: joinCsv(p.ashbyBoards),
          notificationPreferences: {
            inApp: p.notificationPreferences?.inApp ?? true,
            email: p.notificationPreferences?.email ?? false,
            onMatched: p.notificationPreferences?.onMatched ?? true,
            onAutoApplied: p.notificationPreferences?.onAutoApplied ?? true,
            onManualActionRequired: p.notificationPreferences?.onManualActionRequired ?? true,
          },
        });

        const v = vaultRes.vault;
        const loadedVault = {
          fullName: v.fullName || '',
          email: v.email || '',
          phone: v.phone || '',
          location: v.location || '',
          resumeText: v.resumeText || '',
          resumeFileUrl: v.resumeFileUrl || '',
          portfolioUrl: v.portfolioUrl || '',
          linkedinUrl: v.linkedinUrl || '',
          githubUrl: v.githubUrl || '',
          workAuthorization: v.workAuthorization || '',
          yearsOfExperience: v.yearsOfExperience ?? 0,
          skills: Array.isArray(v.skills) ? v.skills : [],
          education: v.education || '',
          projectsOrExperience: v.projectsOrExperience || '',
          screeningAnswers: v.screeningAnswers || [],
          sessionTokens: '',
          hasSessionTokens: Boolean(v.hasSessionTokens),
          sessionTokensMasked: v.sessionTokensMasked || '',
          consentAccepted: Boolean(v.consentAccepted),
          consentVersion: v.consentVersion || 'v1.0',
          consentTimestamp: v.consentTimestamp || null,
        };
        setVault(loadedVault);
        setVaultConsentChecked(Boolean(loadedVault.consentAccepted));
        setProfileOpen(!isVaultComplete(loadedVault));
      } catch (err) {
        if (active) onNotifyRef.current?.('error', err.message || 'Could not load your settings.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token]);

  const toggleProvider = (key) => {
    setProfile((prev) => {
      const exists = prev.enabledProviders.includes(key);
      const next = exists
        ? prev.enabledProviders.filter((k) => k !== key)
        : [...prev.enabledProviders, key];
      return { ...prev, enabledProviders: next.length ? next : [key] };
    });
  };

  const togglePreferredCity = (city) => {
    const current = splitCsv(profile.preferredLocations);
    const exists = current.some((c) => c.toLowerCase() === city.toLowerCase());
    const next = exists
      ? current.filter((c) => c.toLowerCase() !== city.toLowerCase())
      : [...current, city];
    setProfile((prev) => ({ ...prev, preferredLocations: next.join(', ') }));
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    if ((profile.enabled || profile.autoApplyMode === 'full_auto') && !vault.consentAccepted) {
      notify(
        'error',
        'Please tick the consent box and save My Job Profile & Resume before enabling background auto-apply.'
      );
      return;
    }
    setSavingProfile(true);
    try {
      const payload = {
        enabled: profile.enabled,
        targetJobTitles: splitCsv(profile.targetJobTitles),
        requiredSkills: splitCsv(profile.requiredSkills),
        excludedSkills: splitCsv(profile.excludedSkills),
        preferredLocations: splitCsv(profile.preferredLocations),
        country: 'in',
        remotePreference: profile.remotePreference,
        minMatchScore: Number(profile.minMatchScore),
        autoApplyMode: profile.autoApplyMode,
        dailyApplicationCap: Math.min(10, Number(profile.dailyApplicationCap) || 10),
        enabledProviders: profile.enabledProviders.filter((k) => k !== 'mock' && sourcesStatus[k] !== false),
        greenhouseBoards: splitCsv(profile.greenhouseBoards),
        leverSites: splitCsv(profile.leverSites),
        ashbyBoards: splitCsv(profile.ashbyBoards),
        notificationPreferences: profile.notificationPreferences,
      };
      const data = await apiRequest('/api/automation/profile', {
        token,
        method: 'PUT',
        body: payload,
        onAuthError,
      });
      setRemainingToday(data.remainingToday ?? payload.dailyApplicationCap);
      notify('success', 'Automation rules saved successfully!');
    } catch (err) {
      notify('error', err.message || 'Could not save changes. Please check your inputs.');
    } finally {
      setSavingProfile(false);
    }
  };

  const saveVault = async (e) => {
    e.preventDefault();
    if (!vaultConsentChecked) {
      notify('error', 'Please tick the explicit consent checkbox before saving your profile.');
      return;
    }
    if (!isValidIndianPhone(vault.phone)) {
      notify('error', 'Enter a valid 10-digit Indian mobile number (starting with +91).');
      return;
    }

    setSavingVault(true);
    try {
      const payload = {
        fullName: vault.fullName,
        email: vault.email,
        phone: vault.phone,
        location: vault.location,
        resumeText: vault.resumeText,
        resumeFileUrl: vault.resumeFileUrl,
        portfolioUrl: vault.portfolioUrl,
        linkedinUrl: vault.linkedinUrl,
        githubUrl: vault.githubUrl,
        workAuthorization: vault.workAuthorization,
        yearsOfExperience: Number(vault.yearsOfExperience) || 0,
        skills: vault.skills,
        education: vault.education,
        projectsOrExperience: vault.projectsOrExperience,
        screeningAnswers: vault.screeningAnswers.filter((a) => a.questionKey.trim() && a.answer.trim()),
        consentAccepted: true,
        consentVersion: 'v1.0',
      };
      if (vault.sessionTokens.trim()) {
        payload.sessionTokens = vault.sessionTokens.trim();
      }
      const data = await apiRequest('/api/automation/vault', {
        token,
        method: 'PUT',
        body: payload,
        onAuthError,
      });
      setVault((prev) => ({
        ...prev,
        phone: data.vault.phone || prev.phone,
        sessionTokens: '',
        hasSessionTokens: Boolean(data.vault.hasSessionTokens),
        sessionTokensMasked: data.vault.sessionTokensMasked || '',
        consentAccepted: Boolean(data.vault.consentAccepted),
        consentVersion: data.vault.consentVersion || 'v1.0',
        consentTimestamp: data.vault.consentTimestamp || null,
      }));
      setExtractedBanner(false);
      setProfileOpen(false);
      notify('success', 'Your profile & resume details are saved!');
    } catch (err) {
      notify('error', err.message || 'Could not save changes. Please check your inputs.');
    } finally {
      setSavingVault(false);
    }
  };

  const revokeConsent = async () => {
    setRevokingConsent(true);
    try {
      const data = await apiRequest('/api/automation/revoke-consent', {
        token,
        method: 'POST',
        onAuthError,
      });
      setVaultConsentChecked(false);
      setVault((prev) => ({
        ...prev,
        consentAccepted: Boolean(data.vault?.consentAccepted),
      }));
      setProfile((prev) => ({
        ...prev,
        enabled: false,
        autoApplyMode: 'review_queue',
      }));
      notify('success', 'Auto-apply consent revoked and background automation paused.');
    } catch (err) {
      notify('error', err.message || 'Could not revoke consent right now.');
    } finally {
      setRevokingConsent(false);
    }
  };

  const openDeleteModal = () => {
    if (onOpenDeleteAccount) {
      onOpenDeleteAccount();
    } else {
      setDeleteModalOpen(true);
    }
  };

  const handleVerifyGoogleEmail = async (credential) => {
    try {
      const res = await apiRequest('/api/auth/verify-google', {
        token,
        method: 'POST',
        body: { credential },
        onAuthError,
      });
      if (res?.user) onUserUpdated?.(res.user);
      notify('success', 'Your email has been verified with Google!');
    } catch (err) {
      notify('error', err.message || 'Could not verify your email with Google.');
    }
  };

  const handleResumeFile = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      notify('error', 'Resume file must be 5 MB or smaller.');
      return;
    }
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.pdf') && !lowerName.endsWith('.docx')) {
      notify('error', 'Please upload a PDF or DOCX resume file.');
      return;
    }

    setAnalyzingResume(true);
    try {
      const formData = new FormData();
      formData.append('resume', file);
      const { extracted } = await apiUpload('/api/profile/analyze-resume', {
        token,
        formData,
        onAuthError,
      });

      setVault((prev) => ({
        ...prev,
        fullName: extracted.fullName || prev.fullName,
        email: extracted.email || prev.email,
        phone: extracted.phone || prev.phone,
        location: extracted.location || prev.location,
        linkedinUrl: extracted.linkedinUrl || prev.linkedinUrl,
        githubUrl: extracted.githubUrl || prev.githubUrl,
        skills: extracted.skills?.length ? extracted.skills : prev.skills,
        education: extracted.education || prev.education,
        projectsOrExperience: extracted.projectsOrExperience || prev.projectsOrExperience,
        resumeText: extracted.resumeText || prev.resumeText,
      }));
      setExtractedBanner(true);
      setProfileOpen(true);
      notify('success', 'Resume analyzed! Review your details below and click Save My Profile.');
    } catch (err) {
      notify('error', err.message || 'Could not analyze this resume. Please check the file.');
    } finally {
      setAnalyzingResume(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const addSkillTag = () => {
    const cleaned = newSkill.trim();
    if (!cleaned) return;
    if (!vault.skills.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setVault((prev) => ({ ...prev, skills: [...prev.skills, cleaned] }));
    }
    setNewSkill('');
  };

  const removeSkillTag = (skillToRemove) => {
    setVault((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skillToRemove),
    }));
  };

  const clearTokens = async () => {
    try {
      await apiRequest('/api/automation/vault', {
        token,
        method: 'PUT',
        body: { clearSessionTokens: true },
        onAuthError,
      });
      setVault((prev) => ({
        ...prev,
        sessionTokens: '',
        hasSessionTokens: false,
        sessionTokensMasked: '',
      }));
      notify('success', 'Stored portal session tokens cleared.');
    } catch (err) {
      notify('error', err.message || 'Could not clear saved tokens.');
    }
  };

  const triggerMatch = async () => {
    setRunningAction('match');
    try {
      const res = await apiRequest('/api/automation/run-match', {
        token,
        method: 'POST',
        onAuthError,
      });
      const m = res.matchResult;
      const a = res.applyResult;
      let msg = `Checked ${m.fetchedCount} jobs: ${m.matchedCount} new match(es) found.`;
      if (a) {
        msg += ` Applied: ${a.applied}, Finish yourself: ${a.manualActionRequired}.`;
      }
      notify('success', msg);
      if (onDataUpdated) onDataUpdated();
    } catch (err) {
      notify('error', err.message || 'Could not run job search right now.');
    } finally {
      setRunningAction('');
    }
  };

  const triggerApply = async () => {
    setRunningAction('apply');
    try {
      const res = await apiRequest('/api/automation/run-apply', {
        token,
        method: 'POST',
        onAuthError,
      });
      if (res.skippedReason === 'daily_cap_reached') {
        notify('error', 'Daily auto-apply limit reached for today.');
      } else {
        notify(
          'success',
          `Processed ${res.processed} queued job(s): ${res.applied} applied, ${res.manualActionRequired} to finish yourself.`
        );
      }
      if (onDataUpdated) onDataUpdated();
    } catch (err) {
      notify('error', err.message || 'Could not process the apply queue.');
    } finally {
      setRunningAction('');
    }
  };

  const addScreeningRow = () => {
    setVault((prev) => ({
      ...prev,
      screeningAnswers: [...prev.screeningAnswers, { questionKey: '', questionLabel: '', answer: '' }],
    }));
  };

  const updateScreeningRow = (idx, field, val) => {
    setVault((prev) => ({
      ...prev,
      screeningAnswers: prev.screeningAnswers.map((row, i) => (i === idx ? { ...row, [field]: val } : row)),
    }));
  };

  const removeScreeningRow = (idx) => {
    setVault((prev) => ({
      ...prev,
      screeningAnswers: prev.screeningAnswers.filter((_, i) => i !== idx),
    }));
  };

  if (loading) return <p className="text-center text-neutral-400 py-16">Loading your settings…</p>;

  const inputCls =
    'mt-1 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-sm text-neutral-950 focus:outline-none focus:border-neutral-950';
  const labelCls = 'block text-xs uppercase tracking-wider text-neutral-600 font-medium';
  const helperCls = 'mt-1 text-[11px] text-neutral-400 normal-case tracking-normal font-normal';
  const selectedCities = splitCsv(profile.preferredLocations).map((c) => c.toLowerCase());

  const safeDailyCap = Math.min(10, Number(profile.dailyApplicationCap) || 10);
  const vaultReady = isVaultComplete(vault);
  const profileSummaryLabel = vaultReady
    ? `${vault.skills.length} skills saved • Profile ready`
    : vault.skills.length > 0
    ? `${vault.skills.length} skills saved • Tap to review & edit`
    : 'Tap to review & edit';
  const workerAvailable = sourcesStatus.autoApplyWorker !== false;

  return (
    <div className="space-y-5">
      {/* 1. Top Card: Upload Resume (PDF/DOCX) */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const droppedFile = e.dataTransfer.files?.[0];
            if (droppedFile) handleResumeFile(droppedFile);
          }}
          className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
            dragActive
              ? 'border-neutral-950 bg-neutral-100'
              : 'border-gray-200 bg-white hover:border-neutral-400'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(e) => handleResumeFile(e.target.files?.[0])}
            className="hidden"
          />
          <p className="text-sm font-semibold text-neutral-950">
            {analyzingResume ? 'Analyzing your resume…' : 'Upload Resume (PDF/DOCX) — Autodetect Details'}
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            Drag &amp; drop your file here (max 5 MB), or click below to auto-fill your profile fields below.
          </p>
          <button
            type="button"
            disabled={analyzingResume}
            onClick={() => fileInputRef.current?.click()}
            className="mt-3 w-full sm:w-auto rounded-full bg-neutral-950 text-white px-5 py-2 text-xs font-medium uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {analyzingResume ? 'Extracting Details…' : 'Choose PDF or DOCX'}
          </button>

          {(vault.phone || vault.location || vault.skills.length > 0) && (
            <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-center gap-2 text-xs">
              {vault.phone && (
                <span className="rounded-full bg-neutral-100 border border-gray-200 px-3 py-1 text-neutral-700">
                  {vault.phone}
                </span>
              )}
              {vault.location && (
                <span className="rounded-full bg-neutral-100 border border-gray-200 px-3 py-1 text-neutral-700">
                  {vault.location}
                </span>
              )}
              {vault.skills.length > 0 && (
                <span className="rounded-full bg-neutral-100 border border-gray-200 px-3 py-1 text-neutral-700">
                  {vault.skills.slice(0, 4).join(' • ')}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. Collapsible My Job Profile & Resume Details Box */}
      <section className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-xs">
        <button
          type="button"
          aria-expanded={profileOpen}
          onClick={() => setProfileOpen((open) => !open)}
          className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-5 sm:p-6 text-left hover:bg-neutral-50/70 transition-colors"
        >
          <div>
            <h3 className="text-lg font-semibold tracking-tight text-neutral-950">
              My Job Profile &amp; Resume Details
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Review and edit your extracted profile details. Phone &amp; session tokens are AES-256-GCM encrypted.
            </p>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
            <span className="rounded-full border border-gray-200 bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700">
              {profileSummaryLabel}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-neutral-600 transition-transform duration-200 ${
                profileOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </div>
        </button>

        {profileOpen && (
          <form onSubmit={saveVault} className="border-t border-neutral-100 p-5 sm:p-6 space-y-6">
            {extractedBanner && (
              <div className="rounded-xl border border-neutral-950/15 bg-neutral-50 px-4 py-3 text-xs text-neutral-800">
                <span className="font-semibold">Review & Fix Extracted Details:</span> Check the fields below, add or remove skill tags if needed, and click{' '}
                <span className="font-semibold">Save My Profile</span> to store them.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className={labelCls}>
                Full Name
                <input
                  value={vault.fullName}
                  onChange={(e) => setVault({ ...vault, fullName: e.target.value })}
                  placeholder="Your full name"
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Contact Email
                <input
                  type="email"
                  value={vault.email}
                  onChange={(e) => setVault({ ...vault, email: e.target.value })}
                  placeholder="you@example.com"
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Indian Mobile Number (+91)
                <input
                  value={vault.phone}
                  onChange={(e) => setVault({ ...vault, phone: e.target.value })}
                  placeholder="+91 XXXXX XXXXX"
                  className={inputCls}
                />
                <span className={helperCls}>10-digit Indian mobile number, encrypted at rest.</span>
              </label>
              <label className={labelCls}>
                Current City
                <input
                  list="indian-city-suggestions"
                  value={vault.location}
                  onChange={(e) => setVault({ ...vault, location: e.target.value })}
                  placeholder="Bengaluru"
                  className={inputCls}
                />
                <datalist id="indian-city-suggestions">
                  {INDIAN_CITIES.map((city) => (
                    <option key={city} value={city} />
                  ))}
                </datalist>
                <span className={helperCls}>City or remote preference shown on applications.</span>
              </label>
              <label className={labelCls}>
                LinkedIn URL
                <input
                  type="url"
                  value={vault.linkedinUrl}
                  onChange={(e) => setVault({ ...vault, linkedinUrl: e.target.value })}
                  placeholder="https://linkedin.com/in/your-profile"
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                GitHub URL
                <input
                  type="url"
                  value={vault.githubUrl}
                  onChange={(e) => setVault({ ...vault, githubUrl: e.target.value })}
                  placeholder="https://github.com/your-handle"
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Portfolio Website
                <input
                  type="url"
                  value={vault.portfolioUrl}
                  onChange={(e) => setVault({ ...vault, portfolioUrl: e.target.value })}
                  placeholder="https://yourportfolio.in"
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Hosted Resume Link (Optional)
                <input
                  type="url"
                  value={vault.resumeFileUrl}
                  onChange={(e) => setVault({ ...vault, resumeFileUrl: e.target.value })}
                  placeholder="https://drive.google.com/..."
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Work Eligibility
                <input
                  value={vault.workAuthorization}
                  onChange={(e) => setVault({ ...vault, workAuthorization: e.target.value })}
                  placeholder="Authorized to work in India"
                  className={inputCls}
                />
                <span className={helperCls}>Used if an application asks about work eligibility.</span>
              </label>
              <label className={labelCls}>
                Years of Experience
                <input
                  type="number"
                  min="0"
                  max="70"
                  value={vault.yearsOfExperience}
                  onChange={(e) => setVault({ ...vault, yearsOfExperience: Number(e.target.value) })}
                  className={inputCls}
                />
              </label>
            </div>

            {/* Editable Skills Tags */}
            <div>
              <span className={labelCls}>Extracted &amp; Saved Skills</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {vault.skills.length === 0 ? (
                  <span className="text-xs text-neutral-400">No skills added yet. Upload a resume or add skills below.</span>
                ) : (
                  vault.skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 text-white px-3 py-1 text-xs font-medium"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeSkillTag(skill)}
                        aria-label={`Remove ${skill}`}
                        className="text-white/70 hover:text-white"
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
              <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
                <input
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSkillTag();
                    }
                  }}
                  placeholder="Add a skill (e.g. React, Python)"
                  className="flex-1 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-sm focus:outline-none focus:border-neutral-950"
                />
                <button
                  type="button"
                  onClick={addSkillTag}
                  className="w-full sm:w-auto rounded-full border border-neutral-300 px-4 py-2 text-xs font-medium hover:border-neutral-950 transition-colors"
                >
                  + Add Skill
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className={labelCls}>
                Education
                <textarea
                  rows={4}
                  value={vault.education}
                  onChange={(e) => setVault({ ...vault, education: e.target.value })}
                  placeholder="Degree, branch, and university..."
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Projects &amp; Experience Summary
                <textarea
                  rows={4}
                  value={vault.projectsOrExperience}
                  onChange={(e) => setVault({ ...vault, projectsOrExperience: e.target.value })}
                  placeholder="Key projects, internships, or work highlights..."
                  className={inputCls}
                />
              </label>
            </div>

            <label className={labelCls}>
              Full Plain-Text Resume
              <textarea
                rows={5}
                value={vault.resumeText}
                onChange={(e) => setVault({ ...vault, resumeText: e.target.value })}
                placeholder="Extracted automatically when you upload a PDF/DOCX, or paste your resume here..."
                className={inputCls}
              />
              <span className={helperCls}>Used for skill matching and filling long-form application boxes.</span>
            </label>

            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
                <span className={labelCls}>Common Application Answers</span>
                <button
                  type="button"
                  onClick={addScreeningRow}
                  className="self-start sm:self-auto text-xs font-medium text-neutral-950 hover:underline"
                >
                  + Add Answer
                </button>
              </div>
              {vault.screeningAnswers.length === 0 ? (
                <p className="text-xs text-neutral-400">No extra answers saved yet (e.g. relocation readiness).</p>
              ) : (
                <div className="space-y-2">
                  {vault.screeningAnswers.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        placeholder="Question keyword (e.g. relocate)"
                        value={row.questionKey}
                        onChange={(e) => updateScreeningRow(idx, 'questionKey', e.target.value)}
                        className="sm:col-span-4 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs"
                      />
                      <input
                        placeholder="Your answer"
                        value={row.answer}
                        onChange={(e) => updateScreeningRow(idx, 'answer', e.target.value)}
                        className="sm:col-span-7 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeScreeningRow(idx)}
                        className="sm:col-span-1 text-left sm:text-center text-xs text-neutral-400 hover:text-red-600"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-neutral-100 pt-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <span className={labelCls}>Portal Login Cookies (Optional, AES-256-GCM Encrypted)</span>
                {vault.hasSessionTokens && (
                  <button type="button" onClick={clearTokens} className="self-start text-xs text-red-600 hover:underline">
                    Clear saved cookies ({vault.sessionTokensMasked})
                  </button>
                )}
              </div>
              <textarea
                rows={2}
                value={vault.sessionTokens}
                onChange={(e) => setVault({ ...vault, sessionTokens: e.target.value })}
                placeholder={
                  vault.hasSessionTokens
                    ? 'Saved securely on server. Paste new JSON cookies only if replacing.'
                    : 'Optional JSON cookies for portals that require being signed in'
                }
                className={inputCls}
              />
            </div>

            <div className="border-t border-neutral-100 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-neutral-700">
                  Consent Status:{' '}
                  {vault.consentAccepted ? (
                    <span className="text-emerald-700 font-semibold">
                      Active ({vault.consentVersion})
                      {vault.consentTimestamp
                        ? ` · Recorded ${new Date(vault.consentTimestamp).toLocaleDateString('en-IN')}`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-amber-700 font-semibold">Required before saving or auto-applying</span>
                  )}
                </span>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-neutral-700 leading-relaxed cursor-pointer rounded-xl border border-gray-200 bg-neutral-50 p-3.5">
                <input
                  type="checkbox"
                  name="vaultConsent"
                  checked={vaultConsentChecked}
                  onChange={(e) => setVaultConsentChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-neutral-950 flex-shrink-0"
                />
                <span>
                  I agree to RoleRush&apos;s{' '}
                  <button
                    type="button"
                    onClick={() => setLegalTab('terms')}
                    className="underline font-medium text-neutral-950"
                  >
                    Terms of Service
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    onClick={() => setLegalTab('privacy')}
                    className="underline font-medium text-neutral-950"
                  >
                    Privacy Policy
                  </button>
                  , and give explicit consent to store my encrypted resume/profile data and submit job applications on my
                  behalf. I understand RoleRush is an automation tool and does not guarantee interviews or job offers.
                </span>
              </label>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingVault}
                className="w-full sm:w-auto rounded-full bg-neutral-950 text-white px-6 py-2.5 text-sm font-medium hover:bg-neutral-800 disabled:opacity-50 transition-colors"
              >
                {savingVault ? 'Encrypting & Saving…' : 'Save My Profile'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 3. Matching & Auto-Apply Rules Card */}
      <form onSubmit={saveProfile} className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-neutral-100 pb-4">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">Matching &amp; Auto-Apply Rules</h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Tell us what roles and Indian cities you want, and how we should handle matches.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={profile.enabled}
              onChange={(e) => setProfile({ ...profile, enabled: e.target.checked })}
              className="w-4 h-4 accent-neutral-950"
            />
            Auto-Search in Background
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className={labelCls}>
            Target Job Titles
            <input
              value={profile.targetJobTitles}
              onChange={(e) => setProfile({ ...profile, targetJobTitles: e.target.value })}
              placeholder="Full Stack Engineer, Software Developer"
              className={inputCls}
            />
            <span className={helperCls}>Job roles you want to target, separated by commas.</span>
          </label>

          <div className={labelCls}>
            <span>Preferred Cities (India)</span>
            <input
              value={profile.preferredLocations}
              onChange={(e) => setProfile({ ...profile, preferredLocations: e.target.value })}
              placeholder="Bengaluru, Hyderabad, Remote - India"
              className={inputCls}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {INDIAN_CITIES.map((city) => {
                const active = selectedCities.includes(city.toLowerCase());
                return (
                  <button
                    key={city}
                    type="button"
                    onClick={() => togglePreferredCity(city)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors normal-case ${
                      active
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    {active ? `✓ ${city}` : `+ ${city}`}
                  </button>
                );
              })}
            </div>
          </div>

          <label className={labelCls}>
            Required Skills
            <input
              value={profile.requiredSkills}
              onChange={(e) => setProfile({ ...profile, requiredSkills: e.target.value })}
              placeholder="React, Node.js, Express"
              className={inputCls}
            />
            <span className={helperCls}>Skills we should look for in the job description.</span>
          </label>

          <label className={labelCls}>
            Skills to Avoid
            <input
              value={profile.excludedSkills}
              onChange={(e) => setProfile({ ...profile, excludedSkills: e.target.value })}
              placeholder="COBOL, PHP, unpaid"
              className={inputCls}
            />
            <span className={helperCls}>Skip jobs mentioning any of these keywords.</span>
          </label>

          <label className={labelCls}>
            Work Mode
            <select
              value={profile.remotePreference}
              onChange={(e) => setProfile({ ...profile, remotePreference: e.target.value })}
              className={inputCls}
            >
              <option value="any">Any (Remote, Hybrid, or Office)</option>
              <option value="remote_only">Work from Home / Remote Only</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">In-Office</option>
            </select>
            <span className={helperCls}>Filter matches by remote or in-office preference.</span>
          </label>

          <label className={labelCls}>
            How Should We Apply?
            <select
              value={profile.autoApplyMode}
              onChange={(e) => setProfile({ ...profile, autoApplyMode: e.target.value })}
              className={inputCls}
            >
              <option value="review_queue">Review Queue (Wait for my 1-click Approve)</option>
              <option value="full_auto">Full Auto (Apply automatically for me)</option>
            </select>
            <span className={helperCls}>Choose whether to approve matches first or apply automatically.</span>
          </label>

          <label className={labelCls}>
            Minimum Profile Match ({profile.minMatchScore}%)
            <input
              type="range"
              min="0"
              max="100"
              value={profile.minMatchScore}
              onChange={(e) => setProfile({ ...profile, minMatchScore: Number(e.target.value) })}
              className="mt-3 w-full accent-neutral-950"
            />
            <span className={helperCls}>Only save jobs that match at least this percentage.</span>
          </label>

          <label className={labelCls}>
            Daily Auto-Apply Limit (1–10)
            <input
              type="number"
              min="1"
              max="10"
              value={Math.min(10, Number(profile.dailyApplicationCap) || 10)}
              onChange={(e) =>
                setProfile({ ...profile, dailyApplicationCap: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })
              }
              className={inputCls}
            />
            <span className={helperCls}>Hard cap of 10 automated applications per 24h to keep your accounts safe.</span>
          </label>
        </div>

        <div>
          <span className={labelCls}>Job Portals to Search</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {PROVIDERS.map((p) => {
              const isConfigured = sourcesStatus[p.key] !== false;
              const active = isConfigured && profile.enabledProviders.includes(p.key);
              return (
                <button
                  key={p.key}
                  type="button"
                  disabled={!isConfigured}
                  title={
                    isConfigured
                      ? `Search ${p.label}`
                      : `${p.label} is coming soon (API key not configured on server)`
                  }
                  onClick={() => isConfigured && toggleProvider(p.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                    !isConfigured
                      ? 'bg-neutral-100 text-neutral-400 border-gray-200 cursor-not-allowed'
                      : active
                      ? 'bg-neutral-950 text-white border-neutral-950'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <span>{p.label}</span>
                  {!isConfigured && (
                    <span className="rounded-full border border-gray-300 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-600">
                      Coming Soon
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className={helperCls}>
            Remotive, Arbeitnow, Greenhouse, Lever, and Ashby fetch live public postings with zero API keys. Sources marked Coming Soon activate once their server API key is configured.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className={labelCls}>
            Greenhouse Company Slugs
            <input
              value={profile.greenhouseBoards}
              onChange={(e) => setProfile({ ...profile, greenhouseBoards: e.target.value })}
              placeholder="razorpay, browserstack, groww"
              className={inputCls}
            />
            <span className={helperCls}>Leave blank to use default Indian tech startups.</span>
          </label>
          <label className={labelCls}>
            Lever Company Slugs
            <input
              value={profile.leverSites}
              onChange={(e) => setProfile({ ...profile, leverSites: e.target.value })}
              placeholder="cred, zepto, swiggy"
              className={inputCls}
            />
            <span className={helperCls}>Leave blank to use default Indian startup boards.</span>
          </label>
          <label className={labelCls}>
            Ashby Company Slugs
            <input
              value={profile.ashbyBoards}
              onChange={(e) => setProfile({ ...profile, ashbyBoards: e.target.value })}
              placeholder="postman, deel"
              className={inputCls}
            />
            <span className={helperCls}>Open ATS boards eligible for auto-apply.</span>
          </label>
        </div>

        <div className="border-t border-neutral-100 pt-4">
          <span className={labelCls}>Notify Me About</span>
          <div className="mt-2.5 flex flex-wrap gap-4 text-sm text-neutral-700">
            {[
              ['inApp', 'In-App Bell'],
              ['email', 'Email Alerts'],
              ['onMatched', 'New Job Matches'],
              ['onAutoApplied', 'Auto-Applied Jobs'],
              ['onManualActionRequired', 'Finish Applying Yourself'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.notificationPreferences[key]}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      notificationPreferences: {
                        ...profile.notificationPreferences,
                        [key]: e.target.checked,
                      },
                    })
                  }
                  className="accent-neutral-950"
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={savingProfile}
            className="w-full sm:w-auto rounded-full bg-neutral-950 text-white px-6 py-2.5 text-sm font-medium hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {savingProfile ? 'Saving…' : 'Save Automation Rules'}
          </button>
        </div>
      </form>

      {/* 4. Automation Engine Card */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-neutral-950">Automation Engine</h2>
          <p className="text-xs text-neutral-500 mt-1">
            Daily safe auto-applies remaining:{' '}
            <span className="font-semibold text-neutral-950">
              {remainingToday} / {safeDailyCap}
            </span>
          </p>
          {remainingToday <= 0 && (
            <p className="text-xs text-amber-700 mt-1">
              Daily limit reached (0 / {safeDailyCap}). Resets automatically at midnight UTC.
            </p>
          )}
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            disabled={Boolean(runningAction)}
            onClick={triggerMatch}
            className="w-full sm:w-auto rounded-full bg-neutral-950 text-white px-5 py-2.5 text-xs font-medium uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {runningAction === 'match' ? 'Searching…' : 'RUN MATCHER NOW'}
          </button>
          <button
            type="button"
            disabled={Boolean(runningAction) || remainingToday <= 0 || !workerAvailable}
            title={
              workerAvailable
                ? 'Process queued open-ATS applications'
                : 'Headless auto-apply browser worker is coming soon on this server'
            }
            onClick={triggerApply}
            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto rounded-full border border-neutral-300 bg-white text-neutral-950 px-5 py-2.5 text-xs font-medium uppercase tracking-wider hover:border-neutral-950 disabled:opacity-50 transition-colors"
          >
            <span>{runningAction === 'apply' ? 'Applying…' : 'PROCESS AUTO-APPLY QUEUE'}</span>
            {!workerAvailable && (
              <span className="rounded-full border border-gray-300 bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-600">
                Coming Soon
              </span>
            )}
          </button>
        </div>
      </div>

      {/* 5. Account & Data Control Card */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-neutral-950">
              Account &amp; Data Control
            </h3>
            <p className="text-xs text-neutral-500 mt-1 leading-relaxed">
              Permanently delete your RoleRush account, encrypted resume details, automation rules, and tracked job
              history. This action cannot be undone.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600 flex-shrink-0">
            <button type="button" onClick={() => setLegalTab('terms')} className="underline hover:text-neutral-950">
              Terms
            </button>
            <button type="button" onClick={() => setLegalTab('privacy')} className="underline hover:text-neutral-950">
              Privacy
            </button>
            <button type="button" onClick={() => setLegalTab('disclaimer')} className="underline hover:text-neutral-950">
              Disclaimer
            </button>
          </div>
        </div>

        {/* Google Email Verification Status */}
        <div className="rounded-xl border border-gray-200 bg-neutral-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-950">Email Verification</span>
              {user?.emailVerified ? (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  ✓ Verified{user?.authProvider === 'google' ? ' with Google' : ''}
                </span>
              ) : (
                <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                  Not Verified
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 mt-1">
              {user?.emailVerified
                ? `Your account email (${user.email}) is verified.`
                : 'Verify your RoleRush account email using Google Sign-In.'}
            </p>
          </div>
          {!user?.emailVerified && (
            <div className="w-full sm:w-auto sm:min-w-[230px]">
              <GoogleAuthButton
                label="Verify Email with Google"
                onCredential={handleVerifyGoogleEmail}
                onError={(msg) => notify('error', msg)}
              />
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            disabled={revokingConsent || !vault.consentAccepted}
            onClick={revokeConsent}
            className="w-full sm:w-auto rounded-full border border-neutral-300 bg-white px-5 py-2.5 text-xs font-medium text-neutral-800 hover:border-neutral-950 disabled:opacity-50 transition-colors"
          >
            {revokingConsent
              ? 'Revoking…'
              : vault.consentAccepted
              ? 'Revoke Auto-Apply Consent'
              : 'Auto-Apply Consent Revoked'}
          </button>

          <button
            type="button"
            onClick={openDeleteModal}
            className="w-full sm:w-auto rounded-full border border-neutral-300 bg-white px-5 py-2.5 text-xs font-medium text-neutral-800 hover:border-red-600 hover:text-red-600 transition-colors"
          >
            Delete My Account
          </button>
        </div>
      </div>

      <LegalModal open={Boolean(legalTab)} initialTab={legalTab || 'terms'} onClose={() => setLegalTab(null)} />

      <DeleteAccountModal
        open={deleteModalOpen}
        token={token}
        requiresPassword={user?.hasPassword !== false}
        onClose={() => setDeleteModalOpen(false)}
        onAuthError={onAuthError}
        onAccountDeleted={onAccountDeleted}
      />
    </div>
  );
}
