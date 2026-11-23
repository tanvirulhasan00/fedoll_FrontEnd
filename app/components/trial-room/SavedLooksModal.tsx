import React, { useEffect } from "react";
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  setSavedLooksModalOpen,
  loadSavedLook,
  deleteSavedLook,
  fetchSavedLooks,
} from "~/redux/features/trialRoomSlice";
import type { SavedLook, TryOnCategory } from "~/firebase";
import {
  XMarkIcon,
  FolderIcon,
  TrashIcon,
  SparklesIcon,
  UserIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

export const SavedLooksModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((state) => state.auth);
  const { savedLooks, savedLooksModalOpen, loadingSavedLooks } = useAppSelector(
    (state) => state.trialRoom
  );

  useEffect(() => {
    if (savedLooksModalOpen) {
      dispatch(fetchSavedLooks(user?.uid));
    }
  }, [savedLooksModalOpen, user?.uid, dispatch]);

  const handleWearLook = (look: SavedLook) => {
    dispatch(loadSavedLook(look));
    toast.success(`👗 Loaded "${look.name}" onto the ${look.avatarType} model!`);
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
    <Transition show={savedLooksModalOpen} as={React.Fragment}>
      <Dialog
        as="div"
        className="relative z-50"
        onClose={() => dispatch(setSavedLooksModalOpen(false))}
      >
        <TransitionChild
          as={React.Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" />
        </TransitionChild>

        <div className="fixed inset-0 z-10 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4 text-center sm:p-0">
            <TransitionChild
              as={React.Fragment}
              enter="ease-out duration-300"
              enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
              enterTo="opacity-100 translate-y-0 sm:scale-100"
              leave="ease-in duration-200"
              leaveFrom="opacity-100 translate-y-0 sm:scale-100"
              leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
            >
              <DialogPanel className="relative transform overflow-hidden rounded-3xl bg-white dark:bg-neutral-900 text-left shadow-2xl transition-all sm:my-8 w-full sm:max-w-xl border border-stone-200 dark:border-neutral-800">
                {/* Header */}
                <div className="flex items-center justify-between p-5 border-b border-stone-200/80 dark:border-neutral-800">
                  <div className="flex items-center gap-2.5">
                    <div className="size-9 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center">
                      <FolderIcon className="size-5" />
                    </div>
                    <div>
                      <DialogTitle className="text-base font-extrabold text-gray-900 dark:text-white">
                        Saved Outfits & Looks
                      </DialogTitle>
                      <p className="text-xs text-stone-500 dark:text-neutral-400">
                        {savedLooks.length} {savedLooks.length === 1 ? "outfit" : "outfits"} saved in your collection
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => dispatch(setSavedLooksModalOpen(false))}
                    className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-500 transition cursor-pointer"
                  >
                    <XMarkIcon className="size-5" />
                  </button>
                </div>

                {/* Content */}
                <div className="p-5 max-h-[60vh] overflow-y-auto divide-y divide-stone-100 dark:divide-neutral-800">
                  {savedLooks.length === 0 ? (
                    <div className="py-12 text-center flex flex-col items-center">
                      <div className="size-14 rounded-full bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 flex items-center justify-center mb-3">
                        <SparklesIcon className="size-7" />
                      </div>
                      <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                        No Looks Saved Yet
                      </h4>
                      <p className="text-xs text-stone-500 dark:text-neutral-400 mt-1 max-w-xs leading-relaxed">
                        Mix and match clothing, shoes, glasses, and caps on the model, then click &quot;Save Look&quot; to keep your favorite combinations.
                      </p>
                    </div>
                  ) : (
                    savedLooks.map((look) => {
                      const itemsArray = (
                        ["clothing", "shoes", "glasses", "cap"] as TryOnCategory[]
                      )
                        .map((cat) => look.items?.[cat])
                        .filter(Boolean);

                      return (
                        <div
                          key={look.id}
                          className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                {look.name}
                              </h4>
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-neutral-400 capitalize">
                                {look.avatarType} Model
                              </span>
                            </div>

                            {/* Item Thumbnails Row */}
                            <div className="flex items-center gap-1.5 pt-1">
                              {itemsArray.map((item, idx) => (
                                <div
                                  key={idx}
                                  className="size-10 rounded-lg overflow-hidden bg-stone-100 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700"
                                  title={`${item?.product.name}`}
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
                              className="p-2 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-stone-400 hover:text-rose-600 transition cursor-pointer"
                              title="Delete Look"
                            >
                              <TrashIcon className="size-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default SavedLooksModal;
