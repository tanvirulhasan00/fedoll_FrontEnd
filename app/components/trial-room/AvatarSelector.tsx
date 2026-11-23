import React from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import { setAvatar } from "~/redux/features/trialRoomSlice";
import type { AvatarType } from "~/firebase";
import { UserIcon, SparklesIcon } from "@heroicons/react/24/outline";

interface AvatarOption {
  id: AvatarType;
  label: string;
  sublabel: string;
  genderBadge: string;
  avatarIconSvg: React.ReactNode;
}

const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: "male",
    label: "Male Model",
    sublabel: "Adult • Standard Fit",
    genderBadge: "M",
    avatarIconSvg: (
      <svg viewBox="0 0 40 40" className="size-6 fill-current" aria-hidden="true">
        <circle cx="20" cy="11" r="5" />
        <path d="M12 34 L12 24 C12 20 16 18 20 18 C24 18 28 20 28 24 L28 34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
  {
    id: "female",
    label: "Female Model",
    sublabel: "Adult • Tailored Fit",
    genderBadge: "F",
    avatarIconSvg: (
      <svg viewBox="0 0 40 40" className="size-6 fill-current" aria-hidden="true">
        <circle cx="20" cy="11" r="4.8" />
        <path d="M13 34 L15 25 C15 20 17 18 20 18 C23 18 25 20 25 25 L27 34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
  {
    id: "child",
    label: "Child Model",
    sublabel: "Youth • Junior Fit",
    genderBadge: "K",
    avatarIconSvg: (
      <svg viewBox="0 0 40 40" className="size-5 fill-current" aria-hidden="true">
        <circle cx="20" cy="13" r="5.5" />
        <path d="M14 34 L15 26 C15 22 17 20 20 20 C23 20 25 22 25 26 L26 34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
];

export const AvatarSelector: React.FC = () => {
  const dispatch = useAppDispatch();
  const currentAvatar = useAppSelector((state) => state.trialRoom.currentAvatar);

  return (
    <div className="bg-stone-50/80 dark:bg-neutral-900/80 p-3 sm:p-4 rounded-2xl border border-stone-200/80 dark:border-neutral-800 shadow-xs">
      <div className="flex items-center justify-between mb-3 px-1">
        <span className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-neutral-400 flex items-center gap-1.5">
          <UserIcon className="size-3.5 text-orange-600 dark:text-orange-400" />
          <span>Select Model</span>
        </span>
        <span className="text-[11px] font-medium text-stone-500 dark:text-neutral-400">
          2D Mannequin
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3" role="radiogroup" aria-label="Select Avatar Model">
        {AVATAR_OPTIONS.map((option) => {
          const isSelected = currentAvatar === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => dispatch(setAvatar(option.id))}
              className={`relative flex flex-col items-center justify-center p-2.5 sm:p-3 rounded-xl border transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 ${
                isSelected
                  ? "bg-white dark:bg-neutral-950 border-orange-600 dark:border-orange-500 shadow-md shadow-orange-600/15 ring-2 ring-orange-500/30 text-gray-900 dark:text-white"
                  : "bg-white/60 dark:bg-neutral-900/60 border-stone-200 dark:border-neutral-800 text-stone-600 dark:text-neutral-400 hover:border-stone-300 dark:hover:border-neutral-700 hover:bg-white dark:hover:bg-neutral-900"
              }`}
            >
              {/* Active Indicator Pip */}
              {isSelected && (
                <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-orange-600 dark:bg-orange-500 animate-pulse" />
              )}

              <div
                className={`size-9 sm:size-10 rounded-full flex items-center justify-center transition-colors mb-1.5 ${
                  isSelected
                    ? "bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400"
                    : "bg-stone-100 dark:bg-neutral-800 text-stone-500 dark:text-neutral-400"
                }`}
              >
                {option.avatarIconSvg}
              </div>

              <div className="text-center w-full">
                <div className={`text-xs font-bold truncate ${isSelected ? "text-orange-600 dark:text-orange-400" : ""}`}>
                  {option.label}
                </div>
                <div className="text-[10px] text-stone-500 dark:text-neutral-400 font-medium hidden sm:block truncate mt-0.5">
                  {option.sublabel}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default AvatarSelector;
