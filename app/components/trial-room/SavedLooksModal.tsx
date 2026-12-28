import React, { useEffect, useRef, useId } from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  setSavedLooksModalOpen,
  loadSavedLook,
  deleteSavedLook,
  fetchSavedLooks,
} from "~/redux/features/trialRoomSlice";
import { ALL_TRYON_CATEGORIES, type SavedLook } from "~/firebase";
import {
  XMarkIcon,
  FolderIcon,
  TrashIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

export const SavedLooksModal: React.FC = () => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((state) => state.auth);
  const { savedLooks, savedLooksModalOpen } = useAppSelector(
    (state) => state.trialRoom
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (savedLooksModalOpen) {
      dispatch(fetchSavedLooks(user?.uid));
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [savedLooksModalOpen, user?.uid, dispatch]);

  // Light-dismiss fallback for browsers without native closedby="any"
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !savedLooksModalOpen) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dispatch(setSavedLooksModalOpen(false));
      }
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [savedLooksModalOpen, dispatch]);

  const handleWearLook = (look: SavedLook) => {
    dispatch(loadSavedLook(look));
    toast.success(`Loaded "${look.name}" onto the ${look.avatarType} model!`);
  };

  const handleDeleteLook = async (lookId: string, lookName: string) => {
    if (confirm(`Are you sure you want to delete "${lookName}"?`)) {
      try {
        await dispatch(deleteSavedLook({ lookId, userId: user?.uid })).unwrap();
        toast.success(`Deleted "${lookName}".`);
      } catch (err: unknown) {
        const error = err as Error;
        toast.error(error.message || "Could not delete saved look.");
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => dispatch(setSavedLooksModalOpen(false))}
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-[min(94vw,38rem)] p-0 rounded-3xl bg-white dark:bg-neutral-900 text-gray-900 dark:text-white border border-stone-200 dark:border-neutral-800 shadow-2xl overflow-hidden backdrop:bg-black/60 backdrop:backdrop-blur-xs"
    >
      <div className="flex items-center justify-between p-5 border-b border-stone-200/80 dark:border-neutral-800">
        <div className="flex items-center gap-2.5">
          <div className="size-9 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center">
            <FolderIcon className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-base font-extrabold text-gray-900 dark:text-white">
              Saved Outfits &amp; Looks
            </h1>
            <p className="text-xs text-stone-500 dark:text-neutral-400">
              {savedLooks.length} {savedLooks.length === 1 ? "outfit" : "outfits"} saved in your collection
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => dispatch(setSavedLooksModalOpen(false))}
          aria-label="Close Saved Looks"
          className="min-w-9 min-h-9 p-2 rounded-xl hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-500 transition cursor-pointer"
        >
          <XMarkIcon className="size-5" aria-hidden="true" />
        </button>
      </div>

      <div className="p-5 max-h-[60vh] overflow-y-auto divide-y divide-stone-100 dark:divide-neutral-800">
        {savedLooks.length === 0 ? (
          <div className="py-12 text-center flex flex-col items-center">
            <div className="size-14 rounded-full bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 flex items-center justify-center mb-3">
              <SparklesIcon className="size-7" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">
              No Looks Saved Yet
            </h2>
            <p className="text-xs text-stone-500 dark:text-neutral-400 mt-1 max-w-xs leading-relaxed">
              Mix tops, bottoms, shoes, caps, and eyewear on the model, then click &quot;Save Look&quot; to keep your favorite combinations.
            </p>
          </div>
        ) : (
          savedLooks.map((look) => {
            const itemsArray = ALL_TRYON_CATEGORIES.map((cat) => look.items?.[cat]).filter(Boolean);

            return (
              <div
                key={look.id}
                className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                      {look.name}
                    </h2>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-neutral-400 capitalize">
                      {look.avatarType} Model
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    {itemsArray.map((item, idx) => (
                      <div
                        key={idx}
                        className="size-10 rounded-lg overflow-hidden bg-stone-100 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700"
                        title={item?.product.name}
                      >
                        <img
                          src={item?.image}
                          alt={item?.product.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="text-[11px] text-stone-500 dark:text-neutral-400 flex items-center gap-3 pt-0.5">
                    <span>
                      {itemsArray.length} {itemsArray.length === 1 ? "item" : "items"}
                    </span>
                    <span>•</span>
                    <span className="font-extrabold text-orange-600 dark:text-orange-400">
                      ৳{look.totalPrice.toLocaleString()}
                    </span>
                    <span>•</span>
                    <span>{new Date(look.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => handleWearLook(look)}
                    className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-xs transition cursor-pointer"
                  >
                    Wear Look
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteLook(look.id, look.name)}
                    aria-label={`Delete ${look.name}`}
                    className="p-2 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-stone-400 hover:text-rose-600 transition cursor-pointer"
                  >
                    <TrashIcon className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </dialog>
  );
};

export default SavedLooksModal;
