import React, { useEffect } from "react";
import { Link } from "react-router";
import type { Route } from "./+types/about-us";
import Topbar from "~/components/main/Home/Topbar";
import Header from "~/components/main/Home/Header";
import Footer from "~/components/main/Home/Footer";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import { fetchAboutData, setAboutData } from "~/redux/features/aboutSlice";
import { initialAboutData, subscribeToAboutDataFromFirestore } from "~/firebase";
import {
  SparklesIcon,
  GlobeAmericasIcon,
  CubeTransparentIcon,
  HeartIcon,
  CheckBadgeIcon,
  ShieldCheckIcon,
  TruckIcon,
  StarIcon,
  EnvelopeIcon,
  PhoneIcon,
  MapPinIcon,
  ClockIcon,
  ArrowRightIcon,
  BuildingLibraryIcon,
} from "@heroicons/react/24/outline";
import { AboutPageSkeleton } from "~/components/main/Skeletons";

export function meta({}: Route.MetaArgs) {
  return [
    { title: initialAboutData.metaTitle },
    {
      name: "description",
      content: initialAboutData.metaDescription,
    },
  ];
}

export default function AboutUsPage() {
  const dispatch = useAppDispatch();
  const { data: rawData, loading } = useAppSelector((state) => state.about);
  const data = rawData || initialAboutData;

  useEffect(() => {
    dispatch(fetchAboutData());

    const unsubscribe = subscribeToAboutDataFromFirestore((liveData) => {
      dispatch(setAboutData(liveData));
    });

    return () => unsubscribe();
  }, [dispatch]);

  useEffect(() => {
    if (typeof document !== "undefined" && data?.metaTitle) {
      document.title = data.metaTitle;
      if (data.metaDescription) {
        const metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) {
          metaDesc.setAttribute("content", data.metaDescription);
        }
      }
    }
  }, [data?.metaTitle, data?.metaDescription]);

  const getPillarIcon = (iconName: string) => {
    switch (iconName) {
      case "CubeTransparentIcon":
        return <CubeTransparentIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "GlobeAmericasIcon":
        return <GlobeAmericasIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "HeartIcon":
        return <HeartIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "CheckBadgeIcon":
        return <CheckBadgeIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "ShieldCheckIcon":
        return <ShieldCheckIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "TruckIcon":
        return <TruckIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "StarIcon":
        return <StarIcon className="size-6 text-orange-600 dark:text-orange-400" />;
      case "SparklesIcon":
      default:
        return <SparklesIcon className="size-6 text-orange-600 dark:text-orange-400" />;
    }
  };

  const isExternalCta = Boolean(
    data?.ctaButtonLink && /^https?:\/\//i.test(data.ctaButtonLink)
  );

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans selection:bg-orange-500 selection:text-white transition-colors">
      <Topbar />
      <Header />

      <main className="flex-1">
        {loading && !rawData ? (
          <AboutPageSkeleton />
        ) : (
          <>
            {/* Editorial Hero Header */}
            <section className="relative overflow-hidden bg-gradient-to-b from-stone-50 dark:from-neutral-900/50 via-orange-50/20 dark:via-neutral-950 to-white dark:to-neutral-950 border-b border-stone-200/60 dark:border-neutral-800 py-16 sm:py-24 transition-colors">
          <div className="absolute inset-0 opacity-40 bg-[radial-gradient(#ea580c_1px,transparent_1px)] [background-size:24px_24px] pointer-events-none" />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
              <div className="max-w-3xl">
                {data.tagline && (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 text-xs font-semibold uppercase tracking-wider mb-4">
                    <BuildingLibraryIcon className="size-4 text-orange-600 dark:text-orange-400" />
                    {data.tagline}
                  </div>
                )}
                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-gray-900 dark:text-white leading-tight">
                  {data.heroHeadingMain}{" "}
                  {data.heroHeadingAccent && (
                    <>
                      <br />
                      <span className="text-orange-600 dark:text-orange-400 italic font-serif">
                        {data.heroHeadingAccent}
                      </span>
                    </>
                  )}
                </h1>
                {data.subtitle && (
                  <p className="mt-6 text-base sm:text-lg text-gray-600 dark:text-neutral-300 leading-relaxed max-w-2xl">
                    {data.subtitle}
                  </p>
                )}
              </div>
            </div>

            {/* Hero Atelier Banner Image */}
            {data.heroImage && (
              <div className="mt-12 relative rounded-3xl overflow-hidden shadow-2xl border border-stone-200/80 dark:border-neutral-800 aspect-21/9 bg-stone-100 dark:bg-neutral-800">
                <img
                  src={data.heroImage}
                  alt={data.heroImageAlt || "SilkenDrift Atelier"}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    if (e.currentTarget.src !== initialAboutData.heroImage) {
                      e.currentTarget.src = initialAboutData.heroImage;
                    }
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                {data.heroImageCaption && (
                  <div className="absolute bottom-6 left-6 text-white text-xs sm:text-sm font-medium">
                    {data.heroImageCaption}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Our Mission & Craft Story */}
        <section className="py-16 sm:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              {data.missionEyebrow && (
                <span className="text-xs font-bold uppercase tracking-widest text-orange-600 dark:text-orange-400">
                  {data.missionEyebrow}
                </span>
              )}
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900 dark:text-white leading-snug">
                {data.missionHeading}
              </h2>
              {data.missionParagraph1 && (
                <p className="text-gray-600 dark:text-neutral-300 leading-relaxed text-base sm:text-lg">
                  {data.missionParagraph1}
                </p>
              )}
              {data.missionParagraph2 && (
                <p className="text-gray-600 dark:text-neutral-300 leading-relaxed text-base sm:text-lg">
                  {data.missionParagraph2}
                </p>
              )}

              {data.missionHighlights && data.missionHighlights.length > 0 && (
                <div className="pt-4 flex flex-wrap items-center gap-6">
                  {data.missionHighlights.map((highlight, idx) => (
                    <div
                      key={highlight.id || idx}
                      className="border-l-2 border-orange-600 dark:border-orange-500 pl-4"
                    >
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {highlight.value}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-neutral-400">
                        {highlight.label}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 relative">
              <div className="relative rounded-3xl overflow-hidden shadow-xl border border-stone-200 dark:border-neutral-800">
                <img
                  src={data.atelierImage || initialAboutData.atelierImage}
                  alt={data.atelierImageAlt || "Crafting garments"}
                  className="w-full h-[460px] object-cover"
                  onError={(e) => {
                    if (e.currentTarget.src !== initialAboutData.atelierImage) {
                      e.currentTarget.src = initialAboutData.atelierImage;
                    }
                  }}
                />
              </div>
              {data.atelierBadgeText && (
                <div className="absolute -bottom-6 -left-6 bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-800 p-4 rounded-2xl shadow-lg hidden sm:flex items-center gap-3 max-w-xs">
                  <CheckBadgeIcon className="size-8 text-orange-600 dark:text-orange-400 shrink-0" />
                  <p className="text-xs text-gray-700 dark:text-neutral-200 font-semibold leading-tight">
                    {data.atelierBadgeText}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* By The Numbers (Stats Strip) */}
        {data.showStats !== false && data.stats && data.stats.length > 0 && (
          <section className="bg-stone-900 text-white py-16 sm:py-20">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
                {data.stats.map((stat, idx) => (
                  <div
                    key={stat.id || idx}
                    className="p-6 rounded-2xl bg-white/5 border border-white/10 hover:border-orange-500/50 transition duration-300"
                  >
                    <span className="text-4xl sm:text-5xl font-extrabold text-orange-500 font-serif">
                      {stat.value}
                    </span>
                    <h4 className="mt-3 text-base font-bold text-white">
                      {stat.label}
                    </h4>
                    <p className="mt-1 text-xs text-stone-400 leading-relaxed">
                      {stat.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Core Pillars / Values */}
        {data.showValues !== false && data.values && data.values.length > 0 && (
          <section className="py-16 sm:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-16">
              {data.valuesEyebrow && (
                <span className="text-xs font-bold uppercase tracking-widest text-orange-600 dark:text-orange-400">
                  {data.valuesEyebrow}
                </span>
              )}
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900 dark:text-white mt-2">
                {data.valuesHeading}
              </h2>
              {data.valuesSubtitle && (
                <p className="mt-2 text-sm text-gray-500 dark:text-neutral-400">
                  {data.valuesSubtitle}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {data.values.map((val) => (
                <div
                  key={val.id}
                  className="p-8 rounded-3xl bg-stone-50/60 dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 hover:bg-white dark:hover:bg-neutral-800 hover:shadow-lg transition duration-300 flex items-start gap-5"
                >
                  <div className="size-12 rounded-2xl bg-orange-100 dark:bg-orange-950/60 flex items-center justify-center shrink-0">
                    {getPillarIcon(val.icon)}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                      {val.title}
                    </h3>
                    <p className="mt-2 text-sm text-gray-600 dark:text-neutral-300 leading-relaxed">
                      {val.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Milestone Timeline */}
        {data.showMilestones !== false && data.milestones && data.milestones.length > 0 && (
          <section className="py-16 sm:py-20 bg-stone-50 dark:bg-neutral-900/60 border-y border-stone-200/80 dark:border-neutral-800 transition-colors">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-2xl mx-auto mb-14">
                {data.milestonesEyebrow && (
                  <span className="text-xs font-bold uppercase tracking-widest text-orange-600 dark:text-orange-400">
                    {data.milestonesEyebrow}
                  </span>
                )}
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900 dark:text-white mt-2">
                  {data.milestonesHeading}
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {data.milestones.map((m, idx) => (
                  <div
                    key={m.id || idx}
                    className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-800 shadow-xs relative"
                  >
                    <span className="text-2xl font-black text-orange-600 dark:text-orange-400 font-serif">
                      {m.year}
                    </span>
                    <h4 className="mt-2 text-base font-bold text-gray-900 dark:text-white leading-snug">
                      {m.title}
                    </h4>
                    <p className="mt-2 text-xs text-gray-500 dark:text-neutral-400 leading-relaxed">
                      {m.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* The Atelier Team */}
        {data.showTeam !== false && data.team && data.team.length > 0 && (
          <section className="py-16 sm:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-14">
              <div>
                {data.teamEyebrow && (
                  <span className="text-xs font-bold uppercase tracking-widest text-orange-600 dark:text-orange-400">
                    {data.teamEyebrow}
                  </span>
                )}
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900 dark:text-white mt-2">
                  {data.teamHeading}
                </h2>
              </div>
              {data.teamSubtitle && (
                <p className="text-sm text-gray-500 dark:text-neutral-400 max-w-md">
                  {data.teamSubtitle}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {data.team.map((member) => (
                <div
                  key={member.id}
                  className="group rounded-2xl border border-gray-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs hover:shadow-xl transition-all duration-300 flex flex-col"
                >
                  <div className="relative aspect-4/5 overflow-hidden bg-stone-100 dark:bg-neutral-800">
                    <img
                      src={member.avatar}
                      alt={member.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      onError={(e) => {
                        const target = e.currentTarget;
                        target.src =
                          "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80";
                      }}
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-base font-bold text-gray-900 dark:text-white">
                        {member.name}
                      </h3>
                      <p className="text-xs text-orange-600 dark:text-orange-400 font-semibold mt-0.5">
                        {member.role}
                      </p>
                      <p className="mt-3 text-xs text-gray-600 dark:text-neutral-400 leading-relaxed">
                        {member.bio}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Physical Atelier & Concierge Details */}
        {data.showContact !== false && (
          <section className="py-16 bg-stone-900 text-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                <div className="lg:col-span-6 space-y-4">
                  {data.contactEyebrow && (
                    <span className="text-xs font-bold uppercase tracking-widest text-orange-400">
                      {data.contactEyebrow}
                    </span>
                  )}
                  <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
                    {data.contactHeading}
                  </h2>
                  {data.contactSubtitle && (
                    <p className="text-stone-300 text-sm leading-relaxed max-w-lg">
                      {data.contactSubtitle}
                    </p>
                  )}

                  <div className="pt-4 space-y-3 text-xs text-stone-300">
                    {data.contact?.address && (
                      <div className="flex items-center gap-3">
                        <MapPinIcon className="size-5 text-orange-400 shrink-0" />
                        <span>{data.contact.address}</span>
                      </div>
                    )}
                    {data.contact?.email && (
                      <div className="flex items-center gap-3">
                        <EnvelopeIcon className="size-5 text-orange-400 shrink-0" />
                        <a
                          href={`mailto:${data.contact.email}`}
                          className="hover:underline"
                        >
                          {data.contact.email}
                        </a>
                      </div>
                    )}
                    {data.contact?.phone && (
                      <div className="flex items-center gap-3">
                        <PhoneIcon className="size-5 text-orange-400 shrink-0" />
                        <span>{data.contact.phone}</span>
                      </div>
                    )}
                    {data.contact?.hours && (
                      <div className="flex items-center gap-3">
                        <ClockIcon className="size-5 text-orange-400 shrink-0" />
                        <span>{data.contact.hours}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="relative rounded-3xl overflow-hidden border border-white/20 shadow-2xl">
                    <img
                      src={data.craftImage || initialAboutData.craftImage}
                      alt={data.craftImageAlt || "Atelier loom"}
                      className="w-full h-80 object-cover"
                      onError={(e) => {
                        if (e.currentTarget.src !== initialAboutData.craftImage) {
                          e.currentTarget.src = initialAboutData.craftImage;
                        }
                      }}
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center p-6 text-center">
                      <div className="space-y-3">
                        {data.ctaLabel && (
                          <p className="text-sm font-bold text-white uppercase tracking-wider">
                            {data.ctaLabel}
                          </p>
                        )}
                        {isExternalCta ? (
                          <a
                            href={data.ctaButtonLink || "/products"}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs tracking-wide shadow-lg transition cursor-pointer"
                          >
                            <span>{data.ctaButtonText || "Browse All Products"}</span>
                            <ArrowRightIcon className="size-4" />
                          </a>
                        ) : (
                          <Link
                            to={data.ctaButtonLink || "/products"}
                            prefetch="intent"
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs tracking-wide shadow-lg transition cursor-pointer"
                          >
                            <span>{data.ctaButtonText || "Browse All Products"}</span>
                            <ArrowRightIcon className="size-4" />
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
