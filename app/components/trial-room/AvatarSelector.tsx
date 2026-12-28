import React, { useRef, useState } from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  setAvatar,
  setCustomUserPhoto,
  setUseCustomPhoto,
} from "~/redux/features/trialRoomSlice";
import { prepareUserPhotoForTryOn } from "~/services/aiOverlayService";
import type { AvatarType } from "~/firebase";
import {
  UserIcon,
  CameraIcon,
  XMarkIcon,
  SparklesIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

interface StudioModelOption {
  id: AvatarType;
  label: string;
  sublabel: string;
  previewSrc: string;
}

const STUDIO_MODELS: StudioModelOption[] = [
  {
    id: "male",
    label: "Male",
    sublabel: "Adult Regular",
    previewSrc: "/trial-room/avatars/male.png",
  },
  {
    id: "female",
    label: "Female",
    sublabel: "Adult Tailored",
    previewSrc: "/trial-room/avatars/female.png",
  },
  {
    id: "child",
    label: "Child",
    sublabel: "Youth Fit",
    previewSrc: "/trial-room/avatars/child.png",
  },
];

export const AvatarSelector: React.FC = () => {
  const dispatch = useAppDispatch();
  const { currentAvatar, useCustomPhoto, customUserPhoto } = useAppSelector(
    (state) => state.trialRoom
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setProcessingPhoto(true);
    try {
      const prepared = await prepareUserPhotoForTryOn(file, 1024);
      dispatch(setCustomUserPhoto(prepared));
      toast.success("Your photo is ready! Click 'Render Realistic AI Look' to try outfits on yourself.");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not process photo.");
    } finally {
      setProcessingPhoto(false);
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 p-3.5 sm:p-4 rounded-3xl border border-stone-200/90 dark:border-neutral-800 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-xs font-extrabold uppercase tracking-wider text-stone-700 dark:text-neutral-200 flex items-center gap-1.5">
          <UserIcon className="size-3.5 text-orange-600 dark:text-orange-400" aria-hidden="true" />
          <span>Choose Fitting Model</span>
        </span>
        <span className="text-[11px] font-medium text-stone-500 dark:text-neutral-400">
          Studio Models or Your Photo
        </span>
      </div>

      <div
        className="grid grid-cols-4 gap-2"
        role="radiogroup"
        aria-label="Choose Fitting Model"
      >
        {STUDIO_MODELS.map((model) => {
          const isSelected = !useCustomPhoto && currentAvatar === model.id;
          return (
            <button
              key={model.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => dispatch(setAvatar(model.id))}
              className={`group relative flex flex-col items-center p-2 rounded-2xl border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 ${
                isSelected
                  ? "bg-orange-50/70 dark:bg-orange-950/30 border-orange-600 ring-2 ring-orange-500/20 shadow-sm"
                  : "bg-stone-50/70 dark:bg-neutral-900 border-stone-200 dark:border-neutral-800 hover:border-stone-300 dark:hover:border-neutral-700 hover:bg-white dark:hover:bg-neutral-800/80"
              }`}
            >
              <div className="relative size-12 sm:size-14 rounded-xl overflow-hidden bg-gradient-to-b from-stone-100 to-stone-200 dark:from-neutral-800 dark:to-neutral-900 mb-1.5 border border-black/5 dark:border-white/10">
                <img
                  src={model.previewSrc}
                  alt={`${model.label} studio fitting model`}
                  className="w-full h-full object-cover object-top scale-115 group-hover:scale-120 transition-transform duration-300"
                />
              </div>
              <span
                className={`text-xs font-extrabold leading-tight ${
                  isSelected
                    ? "text-orange-600 dark:text-orange-400"
                    : "text-gray-900 dark:text-white"
                }`}
              >
                {model.label}
              </span>
              <span className="text-[10px] text-stone-500 dark:text-neutral-400 hidden sm:block truncate max-w-full">
                {model.sublabel}
              </span>
            </button>
          );
        })}

        {/* 4th Card: Try On Yourself (Personal Photo Upload) */}
        <div
          className={`relative flex flex-col items-center p-2 rounded-2xl border transition-all ${
            useCustomPhoto
              ? "bg-orange-50/70 dark:bg-orange-950/30 border-orange-600 ring-2 ring-orange-500/20 shadow-sm"
              : "bg-stone-50/70 dark:bg-neutral-900 border-dashed border-stone-300 dark:border-neutral-700 hover:border-orange-400 dark:hover:border-orange-500"
          }`}
        >
          <button
            type="button"
            role="radio"
            aria-checked={useCustomPhoto}
            disabled={processingPhoto}
            onClick={() => {
              if (customUserPhoto && !useCustomPhoto) {
                dispatch(setUseCustomPhoto(true));
              } else {
                fileInputRef.current?.click();
              }
            }}
            className="w-full flex flex-col items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 rounded-xl"
          >
            <div className="relative size-12 sm:size-14 rounded-xl overflow-hidden bg-gradient-to-br from-orange-100 to-amber-50 dark:from-orange-950/60 dark:to-neutral-800 mb-1.5 border border-orange-200/70 dark:border-orange-800/50 flex items-center justify-center">
              {customUserPhoto ? (
                <img
                  src={customUserPhoto}
                  alt="Your uploaded photo"
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <CameraIcon className="size-6 text-orange-600 dark:text-orange-400" aria-hidden="true" />
              )}
              <span className="absolute bottom-0.5 right-0.5 bg-orange-600 text-white text-[8px] font-black px-1 rounded">
                AI
              </span>
            </div>
            <span
              className={`text-xs font-extrabold leading-tight ${
                useCustomPhoto
                  ? "text-orange-600 dark:text-orange-400"
                  : "text-gray-900 dark:text-white"
              }`}
            >
              {processingPhoto ? "Loading..." : customUserPhoto ? "My Photo" : "Try On Me"}
            </span>
            <span className="text-[10px] text-stone-500 dark:text-neutral-400 hidden sm:block truncate max-w-full">
              {customUserPhoto ? "Click to swap" : "Upload photo"}
            </span>
          </button>

          {customUserPhoto && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dispatch(setCustomUserPhoto(null));
                toast.info("Removed your uploaded photo from this session.");
              }}
              aria-label="Remove uploaded photo"
              title="Remove uploaded photo"
              className="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-stone-900 dark:bg-white text-white dark:text-stone-900 flex items-center justify-center shadow-sm hover:bg-rose-600 hover:text-white transition cursor-pointer"
            >
              <XMarkIcon className="size-3 stroke-3" aria-hidden="true" />
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoUpload}
            className="hidden"
          />
        </div>
      </div>

      {/* Privacy & Change Photo Bar when using personal photo */}
      {useCustomPhoto && customUserPhoto && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200/80 dark:border-neutral-700/80 text-[11px] text-stone-600 dark:text-neutral-300">
          <span className="flex items-center gap-1.5">
            <ShieldCheckIcon className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Private session only — your photo is never saved to our database.</span>
          </span>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer flex items-center gap-1"
          >
            <SparklesIcon className="size-3.5" aria-hidden="true" />
            <span>Change Photo</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default AvatarSelector;
