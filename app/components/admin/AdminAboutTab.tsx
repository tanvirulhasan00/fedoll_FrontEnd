import React, { useState, useEffect } from "react";
import { Link } from "react-router";
import {
  BuildingLibraryIcon,
  SparklesIcon,
  FlagIcon,
  ChartBarIcon,
  ClockIcon,
  UserGroupIcon,
  MapPinIcon,
  PlusIcon,
  TrashIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  ArrowTopRightOnSquareIcon,
  ArrowPathIcon,
  CheckIcon,
  PhotoIcon,
  CubeTransparentIcon,
  GlobeAmericasIcon,
  HeartIcon,
  CheckBadgeIcon,
  ShieldCheckIcon,
  TruckIcon,
  StarIcon,
  EyeIcon,
  EyeSlashIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import {
  type AboutData,
  type AboutStat,
  type AboutValue,
  type Milestone,
  type MissionHighlight,
  initialAboutData,
  fetchAboutDataFromFirestore,
  saveAboutDataToFirestore,
  seedAboutDataToFirestore,
  subscribeToAboutDataFromFirestore,
  normalizeGoogleDriveImageUrl,
  normalizeAboutData,
} from "~/firebase";
import { useAppDispatch } from "~/redux/hooks/hook";
import { setAboutData as setReduxAboutData } from "~/redux/features/aboutSlice";
import { Spinner } from "~/components/ui/spinner";
import AdminTeamTab from "./AdminTeamTab";

export type AboutSectionTab =
  | "hero"
  | "mission"
  | "stats_values"
  | "milestones"
  | "team"
  | "contact";

interface AdminAboutTabProps {
  initialSection?: AboutSectionTab;
}

const VALUE_ICON_OPTIONS = [
  { value: "CubeTransparentIcon", label: "Craft & Fit (Cube)", Icon: CubeTransparentIcon },
  { value: "SparklesIcon", label: "Quality & Finish (Sparkles)", Icon: SparklesIcon },
  { value: "GlobeAmericasIcon", label: "Fair & Global (Globe)", Icon: GlobeAmericasIcon },
  { value: "HeartIcon", label: "Care & Support (Heart)", Icon: HeartIcon },
  { value: "CheckBadgeIcon", label: "Verified Badge", Icon: CheckBadgeIcon },
  { value: "ShieldCheckIcon", label: "Protection & Trust (Shield)", Icon: ShieldCheckIcon },
  { value: "TruckIcon", label: "Nationwide Delivery (Truck)", Icon: TruckIcon },
  { value: "StarIcon", label: "Excellence (Star)", Icon: StarIcon },
] as const;

const SUB_TABS: { id: AboutSectionTab; label: string; icon: React.ElementType }[] = [
  { id: "hero", label: "Hero & SEO", icon: BuildingLibraryIcon },
  { id: "mission", label: "Mission & Highlights", icon: FlagIcon },
  { id: "stats_values", label: "Stats & Pillars", icon: ChartBarIcon },
  { id: "milestones", label: "Journey Timeline", icon: ClockIcon },
  { id: "team", label: "Our Team", icon: UserGroupIcon },
  { id: "contact", label: "Studio Contact & CTA", icon: MapPinIcon },
];

const moveArrayItem = <T,>(items: T[], index: number, direction: "up" | "down"): T[] => {
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= items.length) return items;
  const copy = [...items];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved);
  return copy;
};

const renderValueIconPreview = (iconName: string) => {
  const match = VALUE_ICON_OPTIONS.find((opt) => opt.value === iconName);
  const IconComp = match?.Icon || SparklesIcon;
  return <IconComp className="size-4 text-orange-600 dark:text-orange-400" />;
};

interface SectionVisibilityToggleProps {
  label: string;
  description: string;
  enabled: boolean;
  onChange: (next: boolean) => void;
}

const SectionVisibilityToggle: React.FC<SectionVisibilityToggleProps> = ({
  label,
  description,
  enabled,
  onChange,
}) => (
  <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200/80 dark:border-neutral-700/80">
    <div className="flex items-start gap-3">
      <div
        className={`size-9 rounded-xl flex items-center justify-center shrink-0 ${
          enabled
            ? "bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400"
            : "bg-stone-200 dark:bg-neutral-700 text-stone-500 dark:text-neutral-400"
        }`}
      >
        {enabled ? <EyeIcon className="size-5" /> : <EyeSlashIcon className="size-5" />}
      </div>
      <div>
        <p className="text-xs font-bold text-gray-900 dark:text-white">{label}</p>
        <p className="text-[11px] text-gray-500 dark:text-neutral-400">{description}</p>
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
        enabled ? "bg-orange-600" : "bg-stone-300 dark:bg-neutral-700"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
          enabled ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  </div>
);

interface ImageUrlFieldProps {
  label: string;
  url: string;
  altValue: string;
  altLabel: string;
  onUrlChange: (val: string) => void;
  onAltChange: (val: string) => void;
  placeholder?: string;
}

const ImageUrlField: React.FC<ImageUrlFieldProps> = ({
  label,
  url,
  altValue,
  altLabel,
  onUrlChange,
  onAltChange,
  placeholder,
}) => {
  const [imgError, setImgError] = useState(false);
  const resolvedUrl = normalizeGoogleDriveImageUrl(url.trim()) || url.trim();

  return (
    <div className="p-4 rounded-2xl bg-stone-50/70 dark:bg-neutral-800/40 border border-stone-200/80 dark:border-neutral-800 space-y-3">
      <div className="flex flex-col sm:flex-row gap-4 items-start">
        <div className="w-full sm:w-40 h-28 rounded-xl bg-stone-200 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 overflow-hidden shrink-0 flex items-center justify-center relative">
          {resolvedUrl && !imgError ? (
            <img
              src={resolvedUrl}
              alt={altValue || label}
              className="w-full h-full object-cover"
              onError={() => setImgError(true)}
            />
          ) : (
            <div className="flex flex-col items-center gap-1 text-stone-400 p-2 text-center">
              <PhotoIcon className="size-6" />
              <span className="text-[10px]">{imgError ? "Invalid image" : "No image"}</span>
            </div>
          )}
        </div>

        <div className="flex-1 w-full space-y-2.5">
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
              {label}
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => {
                setImgError(false);
                onUrlChange(e.target.value);
              }}
              placeholder={placeholder || "https://images.unsplash.com/... or Google Drive link"}
              className="w-full px-3.5 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl text-xs font-mono text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            />
            <p className="text-[10px] text-gray-500 dark:text-neutral-400 mt-1">
              Supports direct image URLs and Google Drive share links (auto-converted to CDN URLs).
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
              {altLabel}
            </label>
            <input
              type="text"
              value={altValue}
              onChange={(e) => onAltChange(e.target.value)}
              className="w-full px-3.5 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            />
          </div>
        </div>
      </div>

      {imgError && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 font-medium">
          <ExclamationTriangleIcon className="size-3.5" />
          <span>Preview could not load. Please double check the image URL before saving.</span>
        </p>
      )}
    </div>
  );
};

export const AdminAboutTab: React.FC<AdminAboutTabProps> = ({ initialSection = "hero" }) => {
  const dispatch = useAppDispatch();
  const [activeSection, setActiveSection] = useState<AboutSectionTab>(initialSection);
  const [formData, setFormData] = useState<AboutData>(initialAboutData);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    let mounted = true;

    fetchAboutDataFromFirestore()
      .then((data) => {
        if (mounted) {
          setFormData(normalizeAboutData(data));
          setIsLoading(false);
        }
      })
      .catch((err) => {
        console.warn("Failed to load About Us data:", err);
        if (mounted) setIsLoading(false);
      });

    // Keep team array in sync with live edits from AdminTeamTab without discarding unsaved text drafts
    const unsubscribe = subscribeToAboutDataFromFirestore((liveData) => {
      if (!mounted) return;
      setFormData((prev) => ({
        ...prev,
        team: liveData.team || prev.team,
      }));
      dispatch(setReduxAboutData(liveData));
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [dispatch]);

  const updateField = <K extends keyof AboutData>(field: K, value: AboutData[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setHasUnsavedChanges(true);
  };

  const updateContactField = (field: keyof AboutData["contact"], value: string) => {
    setFormData((prev) => ({
      ...prev,
      contact: {
        ...prev.contact,
        [field]: value,
      },
    }));
    setHasUnsavedChanges(true);
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    try {
      // Omit team so concurrent team updates managed by AdminTeamTab are never overwritten accidentally
      const { team: _ignoredTeam, ...contentWithoutTeam } = formData;
      const res = await saveAboutDataToFirestore(contentWithoutTeam);
      setFormData(res.data);
      dispatch(setReduxAboutData(res.data));
      setHasUnsavedChanges(false);
      toast.success("About Us page changes published live to storefront!");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to save About Us page data.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    if (
      !window.confirm(
        "Reset all About Us content (headings, stories, stats, values, milestones, contact, and team) back to the default template?"
      )
    ) {
      return;
    }

    setIsResetting(true);
    try {
      await seedAboutDataToFirestore(true);
      const fresh = await fetchAboutDataFromFirestore();
      setFormData(fresh);
      dispatch(setReduxAboutData(fresh));
      setHasUnsavedChanges(false);
      toast.success("About Us page reset to default content!");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to reset About Us page.");
    } finally {
      setIsResetting(false);
    }
  };

  // Array editors
  const addMissionHighlight = () => {
    const next: MissionHighlight = {
      id: `mh-${Date.now()}`,
      value: "100%",
      label: "New Highlight",
    };
    updateField("missionHighlights", [...(formData.missionHighlights || []), next]);
  };

  const addStat = () => {
    const next: AboutStat = {
      id: `stat-${Date.now()}`,
      value: "10K+",
      label: "New Metric",
      description: "Describe this milestone or customer achievement.",
    };
    updateField("stats", [...(formData.stats || []), next]);
  };

  const addValuePillar = () => {
    const next: AboutValue = {
      id: `val-${Date.now()}`,
      icon: "SparklesIcon",
      title: "New Brand Promise",
      description: "Explain what makes SilkenDrift stand out to shoppers.",
    };
    updateField("values", [...(formData.values || []), next]);
  };

  const addMilestone = () => {
    const next: Milestone = {
      id: `ms-${Date.now()}`,
      year: String(new Date().getFullYear()),
      title: "New Milestone",
      description: "Describe this important moment in our journey.",
    };
    updateField("milestones", [...(formData.milestones || []), next]);
  };

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-neutral-900 rounded-3xl p-12 border border-stone-200/80 dark:border-neutral-800 flex flex-col items-center justify-center gap-3">
        <Spinner className="size-8 text-orange-600" />
        <p className="text-xs text-gray-500 dark:text-neutral-400 font-medium">
          Loading About Us page configuration...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white dark:bg-neutral-900 p-6 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-2xl bg-orange-100 dark:bg-orange-950/60 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
            <BuildingLibraryIcon className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-black text-gray-900 dark:text-white">
                About Us Page CMS
              </h2>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                100% Dynamic Live
              </span>
              {hasUnsavedChanges && (
                <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                  Unsaved Changes
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-1">
              Edit every heading, story paragraph, highlight badge, statistic, pillar, milestone, image, team member, and studio contact shown on{" "}
              <Link
                to="/about-us"
                target="_blank"
                rel="noreferrer"
                className="text-orange-600 dark:text-orange-400 hover:underline font-semibold inline-flex items-center gap-0.5"
              >
                /about-us
                <ArrowTopRightOnSquareIcon className="size-3" />
              </Link>
              .
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <Link
            to="/about-us"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-stone-700 dark:text-neutral-200 transition flex items-center gap-1.5"
          >
            <span>Preview Live Page</span>
            <ArrowTopRightOnSquareIcon className="size-3.5" />
          </Link>

          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={isSaving || isResetting}
            className="px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-stone-700 dark:text-neutral-200 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <ArrowPathIcon className={`size-4 ${isResetting ? "animate-spin" : ""}`} />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveAll()}
            disabled={isSaving || isResetting}
            className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs shadow-md shadow-orange-500/20 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isSaving ? <Spinner className="size-3.5 text-white" /> : <CheckIcon className="size-4 stroke-2" />}
            <span>{isSaving ? "Publishing..." : "Publish Changes"}</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2 bg-white dark:bg-neutral-900 p-2 rounded-2xl border border-stone-200/80 dark:border-neutral-800">
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                isActive
                  ? "bg-orange-600 text-white shadow-sm"
                  : "text-stone-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-800"
              }`}
            >
              <Icon className="size-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Section Panels */}
      {activeSection === "hero" && (
        <form
          onSubmit={handleSaveAll}
          className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-6"
        >
          <div className="border-b border-stone-100 dark:border-neutral-800 pb-4">
            <h3 className="text-base font-black text-gray-900 dark:text-white">
              Hero Banner, Headlines &amp; Page SEO
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
              Customize the main editorial headline, badge, subtitle, hero atelier photograph, and browser metadata.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Hero Eyebrow Badge
              </label>
              <input
                type="text"
                value={formData.tagline}
                onChange={(e) => updateField("tagline", e.target.value)}
                placeholder="Our Brand Story"
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Hero Banner Overlay Caption
              </label>
              <input
                type="text"
                value={formData.heroImageCaption}
                onChange={(e) => updateField("heroImageCaption", e.target.value)}
                placeholder="SilkenDrift Studio & Workshop, Dhaka, Bangladesh"
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Main Headline (Line 1)
              </label>
              <input
                type="text"
                value={formData.heroHeadingMain}
                onChange={(e) => updateField("heroHeadingMain", e.target.value)}
                placeholder="Export Quality Clothes."
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white font-bold focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Highlighted Serif Accent (Line 2)
              </label>
              <input
                type="text"
                value={formData.heroHeadingAccent}
                onChange={(e) => updateField("heroHeadingAccent", e.target.value)}
                placeholder="Crafted in Bangladesh."
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-orange-600 dark:text-orange-400 font-serif italic font-bold focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
              Hero Subtitle Paragraph
            </label>
            <textarea
              rows={3}
              value={formData.subtitle}
              onChange={(e) => updateField("subtitle", e.target.value)}
              className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            />
          </div>

          <ImageUrlField
            label="Hero Banner Image URL"
            url={formData.heroImage}
            altValue={formData.heroImageAlt}
            altLabel="Hero Banner Image Alt Text"
            onUrlChange={(val) => updateField("heroImage", val)}
            onAltChange={(val) => updateField("heroImageAlt", val)}
          />

          <div className="pt-4 border-t border-stone-100 dark:border-neutral-800 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
              Page SEO &amp; Browser Metadata
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Browser Page Title
                </label>
                <input
                  type="text"
                  value={formData.metaTitle}
                  onChange={(e) => updateField("metaTitle", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  SEO Meta Description
                </label>
                <input
                  type="text"
                  value={formData.metaDescription}
                  onChange={(e) => updateField("metaDescription", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Spinner className="size-3.5 text-white" />}
              <span>Save &amp; Publish Changes</span>
            </button>
          </div>
        </form>
      )}

      {activeSection === "mission" && (
        <form
          onSubmit={handleSaveAll}
          className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-6"
        >
          <div className="border-b border-stone-100 dark:border-neutral-800 pb-4">
            <h3 className="text-base font-black text-gray-900 dark:text-white">
              Our Mission, Story &amp; Founding Highlights
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
              Customize the founding conviction narrative, story paragraphs, highlight numbers, and atelier portrait.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Section Eyebrow Label
              </label>
              <input
                type="text"
                value={formData.missionEyebrow}
                onChange={(e) => updateField("missionEyebrow", e.target.value)}
                placeholder="The Founding Conviction"
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Mission Heading
              </label>
              <input
                type="text"
                value={formData.missionHeading}
                onChange={(e) => updateField("missionHeading", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white font-bold focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Story Paragraph 1
              </label>
              <textarea
                rows={4}
                value={formData.missionParagraph1}
                onChange={(e) => updateField("missionParagraph1", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Story Paragraph 2
              </label>
              <textarea
                rows={4}
                value={formData.missionParagraph2}
                onChange={(e) => updateField("missionParagraph2", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            </div>
          </div>

          {/* Key Highlights under Mission */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                  Mission Callout Highlights ({formData.missionHighlights?.length || 0})
                </h4>
                <p className="text-[11px] text-gray-500 dark:text-neutral-400">
                  Displayed directly below the mission paragraphs (e.g., 2021 / Founded in Dhaka).
                </p>
              </div>
              <button
                type="button"
                onClick={addMissionHighlight}
                className="px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-neutral-800 hover:bg-stone-200 dark:hover:bg-neutral-700 text-xs font-bold text-stone-800 dark:text-neutral-200 flex items-center gap-1.5 cursor-pointer transition"
              >
                <PlusIcon className="size-3.5" />
                <span>Add Highlight</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {formData.missionHighlights?.map((mh, idx) => (
                <div
                  key={mh.id || idx}
                  className="p-3.5 rounded-2xl bg-stone-50 dark:bg-neutral-800/50 border border-stone-200/80 dark:border-neutral-700 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold text-stone-400">
                      #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          updateField(
                            "missionHighlights",
                            moveArrayItem(formData.missionHighlights, idx, "up")
                          )
                        }
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUpIcon className="size-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === formData.missionHighlights.length - 1}
                        onClick={() =>
                          updateField(
                            "missionHighlights",
                            moveArrayItem(formData.missionHighlights, idx, "down")
                          )
                        }
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDownIcon className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateField(
                            "missionHighlights",
                            formData.missionHighlights.filter((_, i) => i !== idx)
                          )
                        }
                        className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-600 cursor-pointer"
                      >
                        <TrashIcon className="size-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={mh.value}
                    onChange={(e) => {
                      const updated = formData.missionHighlights.map((item, i) =>
                        i === idx ? { ...item, value: e.target.value } : item
                      );
                      updateField("missionHighlights", updated);
                    }}
                    placeholder="Value (e.g. 2021)"
                    className="w-full px-3 py-1.5 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-lg font-bold text-gray-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={mh.label}
                    onChange={(e) => {
                      const updated = formData.missionHighlights.map((item, i) =>
                        i === idx ? { ...item, label: e.target.value } : item
                      );
                      updateField("missionHighlights", updated);
                    }}
                    placeholder="Label (e.g. Founded in Dhaka)"
                    className="w-full px-3 py-1.5 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-lg text-gray-700 dark:text-neutral-300"
                  />
                </div>
              ))}
            </div>
          </div>

          <ImageUrlField
            label="Atelier Portrait Image URL"
            url={formData.atelierImage}
            altValue={formData.atelierImageAlt}
            altLabel="Atelier Image Alt Text"
            onUrlChange={(val) => updateField("atelierImage", val)}
            onAltChange={(val) => updateField("atelierImageAlt", val)}
          />

          <div className="text-xs">
            <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
              Floating Quality Badge Text (Overlay on Atelier Portrait)
            </label>
            <input
              type="text"
              value={formData.atelierBadgeText}
              onChange={(e) => updateField("atelierBadgeText", e.target.value)}
              placeholder="Hand-inspected by master tailors before every delivery."
              className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Spinner className="size-3.5 text-white" />}
              <span>Save &amp; Publish Changes</span>
            </button>
          </div>
        </form>
      )}

      {activeSection === "stats_values" && (
        <form onSubmit={handleSaveAll} className="space-y-6">
          {/* Stats Card */}
          <div className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 dark:border-neutral-800 pb-4">
              <div>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  By The Numbers — Key Metrics Strip ({formData.stats?.length || 0})
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
                  Highlighted figures rendered in the dark metrics banner.
                </p>
              </div>
              <button
                type="button"
                onClick={addStat}
                className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <PlusIcon className="size-4" />
                <span>Add Stat Card</span>
              </button>
            </div>

            <SectionVisibilityToggle
              label="Display Key Metrics Strip"
              description="Toggle whether the dark numbers banner appears on /about-us."
              enabled={formData.showStats}
              onChange={(val) => updateField("showStats", val)}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {formData.stats?.map((stat, idx) => (
                <div
                  key={stat.id || idx}
                  className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-800/50 border border-stone-200/80 dark:border-neutral-700 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-bold text-orange-600 dark:text-orange-400">
                      Stat #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => updateField("stats", moveArrayItem(formData.stats, idx, "up"))}
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUpIcon className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === formData.stats.length - 1}
                        onClick={() => updateField("stats", moveArrayItem(formData.stats, idx, "down"))}
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDownIcon className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateField(
                            "stats",
                            formData.stats.filter((_, i) => i !== idx)
                          )
                        }
                        className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-600 cursor-pointer"
                      >
                        <TrashIcon className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                        Big Value
                      </label>
                      <input
                        type="text"
                        value={stat.value}
                        onChange={(e) => {
                          const updated = formData.stats.map((item, i) =>
                            i === idx ? { ...item, value: e.target.value } : item
                          );
                          updateField("stats", updated);
                        }}
                        placeholder="e.g. 25,000+"
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-orange-600 dark:text-orange-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                        Title
                      </label>
                      <input
                        type="text"
                        value={stat.label}
                        onChange={(e) => {
                          const updated = formData.stats.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item
                          );
                          updateField("stats", updated);
                        }}
                        placeholder="Happy Customers"
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl font-semibold text-gray-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                      Description
                    </label>
                    <textarea
                      rows={2}
                      value={stat.description}
                      onChange={(e) => {
                        const updated = formData.stats.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item
                        );
                        updateField("stats", updated);
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-700 dark:text-neutral-300"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Core Values / Pillars Card */}
          <div className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 dark:border-neutral-800 pb-4">
              <div>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  Brand Promises &amp; Core Pillars ({formData.values?.length || 0})
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
                  Configure the section titles and value cards shown under &quot;What We Stand For&quot;.
                </p>
              </div>
              <button
                type="button"
                onClick={addValuePillar}
                className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <PlusIcon className="size-4" />
                <span>Add Pillar Card</span>
              </button>
            </div>

            <SectionVisibilityToggle
              label="Display Core Pillars Section"
              description="Toggle whether the promises / core values grid appears on /about-us."
              enabled={formData.showValues}
              onChange={(val) => updateField("showValues", val)}
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Section Eyebrow
                </label>
                <input
                  type="text"
                  value={formData.valuesEyebrow}
                  onChange={(e) => updateField("valuesEyebrow", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Section Heading
                </label>
                <input
                  type="text"
                  value={formData.valuesHeading}
                  onChange={(e) => updateField("valuesHeading", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Section Subtitle
                </label>
                <input
                  type="text"
                  value={formData.valuesSubtitle}
                  onChange={(e) => updateField("valuesSubtitle", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {formData.values?.map((val, idx) => (
                <div
                  key={val.id || idx}
                  className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-800/50 border border-stone-200/80 dark:border-neutral-700 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="size-7 rounded-lg bg-orange-100 dark:bg-orange-950/60 flex items-center justify-center">
                        {renderValueIconPreview(val.icon)}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-stone-500">
                        Pillar #{idx + 1}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => updateField("values", moveArrayItem(formData.values, idx, "up"))}
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUpIcon className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === formData.values.length - 1}
                        onClick={() => updateField("values", moveArrayItem(formData.values, idx, "down"))}
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDownIcon className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateField(
                            "values",
                            formData.values.filter((_, i) => i !== idx)
                          )
                        }
                        className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-600 cursor-pointer"
                      >
                        <TrashIcon className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                        Icon
                      </label>
                      <select
                        value={val.icon}
                        onChange={(e) => {
                          const updated = formData.values.map((item, i) =>
                            i === idx ? { ...item, icon: e.target.value } : item
                          );
                          updateField("values", updated);
                        }}
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white cursor-pointer"
                      >
                        {VALUE_ICON_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                        Title
                      </label>
                      <input
                        type="text"
                        value={val.title}
                        onChange={(e) => {
                          const updated = formData.values.map((item, i) =>
                            i === idx ? { ...item, title: e.target.value } : item
                          );
                          updateField("values", updated);
                        }}
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                      Description
                    </label>
                    <textarea
                      rows={2}
                      value={val.description}
                      onChange={(e) => {
                        const updated = formData.values.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item
                        );
                        updateField("values", updated);
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-700 dark:text-neutral-300"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer"
              >
                {isSaving && <Spinner className="size-3.5 text-white" />}
                <span>Save &amp; Publish Changes</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {activeSection === "milestones" && (
        <form
          onSubmit={handleSaveAll}
          className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 dark:border-neutral-800 pb-4">
            <div>
              <h3 className="text-base font-black text-gray-900 dark:text-white">
                Journey &amp; Milestone Timeline ({formData.milestones?.length || 0})
              </h3>
              <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
                Chronicle the growth of your brand across Bangladesh.
              </p>
            </div>
            <button
              type="button"
              onClick={addMilestone}
              className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <PlusIcon className="size-4" />
              <span>Add Milestone</span>
            </button>
          </div>

          <SectionVisibilityToggle
            label="Display Milestone Timeline Section"
            description="Toggle whether the Our Journey timeline appears on /about-us."
            enabled={formData.showMilestones}
            onChange={(val) => updateField("showMilestones", val)}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Section Eyebrow
              </label>
              <input
                type="text"
                value={formData.milestonesEyebrow}
                onChange={(e) => updateField("milestonesEyebrow", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Section Heading
              </label>
              <input
                type="text"
                value={formData.milestonesHeading}
                onChange={(e) => updateField("milestonesHeading", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {formData.milestones?.map((m, idx) => (
              <div
                key={m.id || idx}
                className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-800/50 border border-stone-200/80 dark:border-neutral-700 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold text-orange-600 dark:text-orange-400">
                    Milestone #{idx + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() =>
                        updateField("milestones", moveArrayItem(formData.milestones, idx, "up"))
                      }
                      className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUpIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === formData.milestones.length - 1}
                      onClick={() =>
                        updateField("milestones", moveArrayItem(formData.milestones, idx, "down"))
                      }
                      className="p-1 rounded hover:bg-stone-200 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDownIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateField(
                          "milestones",
                          formData.milestones.filter((_, i) => i !== idx)
                        )
                      }
                      className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-600 cursor-pointer"
                    >
                      <TrashIcon className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                      Year
                    </label>
                    <input
                      type="text"
                      value={m.year}
                      onChange={(e) => {
                        const updated = formData.milestones.map((item, i) =>
                          i === idx ? { ...item, year: e.target.value } : item
                        );
                        updateField("milestones", updated);
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl font-black text-orange-600 dark:text-orange-400 font-serif"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                      Title
                    </label>
                    <input
                      type="text"
                      value={m.title}
                      onChange={(e) => {
                        const updated = formData.milestones.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item
                        );
                        updateField("milestones", updated);
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-neutral-400 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={m.description}
                    onChange={(e) => {
                      const updated = formData.milestones.map((item, i) =>
                        i === idx ? { ...item, description: e.target.value } : item
                      );
                      updateField("milestones", updated);
                    }}
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-700 dark:text-neutral-300"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Spinner className="size-3.5 text-white" />}
              <span>Save &amp; Publish Changes</span>
            </button>
          </div>
        </form>
      )}

      {activeSection === "team" && (
        <div className="space-y-6">
          {/* Team Section Header Editor */}
          <form
            onSubmit={handleSaveAll}
            className="bg-white dark:bg-neutral-900 p-6 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-5"
          >
            <div className="border-b border-stone-100 dark:border-neutral-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  Team Section Visibility &amp; Headings
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
                  Customize the intro headings above the team cards below. Individual team members save immediately when edited.
                </p>
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                {isSaving && <Spinner className="size-3.5 text-white" />}
                <span>Save Section Headings</span>
              </button>
            </div>

            <SectionVisibilityToggle
              label="Display Our Team Section"
              description="Toggle whether the Atelier Team section is shown on /about-us."
              enabled={formData.showTeam}
              onChange={(val) => updateField("showTeam", val)}
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Team Eyebrow
                </label>
                <input
                  type="text"
                  value={formData.teamEyebrow}
                  onChange={(e) => updateField("teamEyebrow", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Team Heading
                </label>
                <input
                  type="text"
                  value={formData.teamHeading}
                  onChange={(e) => updateField("teamHeading", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Team Description
                </label>
                <input
                  type="text"
                  value={formData.teamSubtitle}
                  onChange={(e) => updateField("teamSubtitle", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
                />
              </div>
            </div>
          </form>

          {/* Existing Real-Time Team Manager */}
          <AdminTeamTab canManage={true} />
        </div>
      )}

      {activeSection === "contact" && (
        <form
          onSubmit={handleSaveAll}
          className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-6"
        >
          <div className="border-b border-stone-100 dark:border-neutral-800 pb-4">
            <h3 className="text-base font-black text-gray-900 dark:text-white">
              Physical Studio Details, Contact Info &amp; Bottom CTA
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
              Update Dhaka studio address, support email, phone, operating hours, and the closing call-to-action card.
            </p>
          </div>

          <SectionVisibilityToggle
            label="Display Physical Studio & CTA Section"
            description="Toggle whether the bottom studio address and collection CTA section appears on /about-us."
            enabled={formData.showContact}
            onChange={(val) => updateField("showContact", val)}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Section Eyebrow
              </label>
              <input
                type="text"
                value={formData.contactEyebrow}
                onChange={(e) => updateField("contactEyebrow", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Section Heading
              </label>
              <input
                type="text"
                value={formData.contactHeading}
                onChange={(e) => updateField("contactHeading", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
              Studio Intro Text
            </label>
            <textarea
              rows={2}
              value={formData.contactSubtitle}
              onChange={(e) => updateField("contactSubtitle", e.target.value)}
              className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Studio Address
              </label>
              <input
                type="text"
                value={formData.contact.address}
                onChange={(e) => updateContactField("address", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Support Email
              </label>
              <input
                type="email"
                value={formData.contact.email}
                onChange={(e) => updateContactField("email", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Phone / Hotline
              </label>
              <input
                type="text"
                value={formData.contact.phone}
                onChange={(e) => updateContactField("phone", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                Opening Hours
              </label>
              <input
                type="text"
                value={formData.contact.hours}
                onChange={(e) => updateContactField("hours", e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 dark:border-neutral-800 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
              Bottom CTA Card &amp; Craft Image
            </h4>

            <ImageUrlField
              label="Craft Loom Card Image URL"
              url={formData.craftImage}
              altValue={formData.craftImageAlt}
              altLabel="Craft Image Alt Text"
              onUrlChange={(val) => updateField("craftImage", val)}
              onAltChange={(val) => updateField("craftImageAlt", val)}
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  CTA Overlay Label
                </label>
                <input
                  type="text"
                  value={formData.ctaLabel}
                  onChange={(e) => updateField("ctaLabel", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  CTA Button Text
                </label>
                <input
                  type="text"
                  value={formData.ctaButtonText}
                  onChange={(e) => updateField("ctaButtonText", e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl font-bold text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  CTA Destination Route / URL
                </label>
                <input
                  type="text"
                  value={formData.ctaButtonLink}
                  onChange={(e) => updateField("ctaButtonLink", e.target.value)}
                  placeholder="/products"
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 rounded-xl font-mono text-gray-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          <div className="bg-stone-50 dark:bg-neutral-800/60 border border-stone-200/80 dark:border-neutral-700 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-stone-600 dark:text-neutral-400">
            <InformationCircleIcon className="size-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <span>
              All changes save to Cloud Firestore (<code className="font-mono">about_page/main</code>) and sync to visitors in real time.
            </span>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Spinner className="size-3.5 text-white" />}
              <span>Save &amp; Publish Changes</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default AdminAboutTab;
