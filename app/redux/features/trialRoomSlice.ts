import {
  createSlice,
  createAsyncThunk,
  type PayloadAction,
} from "@reduxjs/toolkit";
import {
  type ProductItem,
  type TryOnCategory,
  type TryOnAvatarGender,
  isProductCompatibleWithAvatar,
  inferTryOnCategory,
  getVariantImages,
  ALL_TRYON_CATEGORIES,
  type AvatarType,
  type SelectedLookItem,
  type SelectedLookItemsMap,
  type SavedLook,
  fetchUserSavedLooksFromFirestore,
  saveUserLookToFirestore,
  deleteUserLookFromFirestore,
  getLocalSavedLooks,
} from "~/firebase";

const LOCAL_STORAGE_SELECTIONS_KEY = "fedoll_trial_room_selections_v4";

interface SavedSelections {
  avatar: AvatarType;
  items: SelectedLookItemsMap;
}

const loadInitialSelections = (): SavedSelections => {
  if (typeof window === "undefined") {
    return { avatar: "male", items: {} };
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SELECTIONS_KEY);
    if (!raw) return { avatar: "male", items: {} };
    const parsed = JSON.parse(raw);
    return {
      avatar: parsed.avatar || "male",
      items: parsed.items || {},
    };
  } catch {
    return { avatar: "male", items: {} };
  }
};

const persistSelections = (avatar: AvatarType, items: SelectedLookItemsMap) => {
  if (typeof window === "undefined") return;
  try {
    const compact: SelectedLookItemsMap = {};
    for (const cat of ALL_TRYON_CATEGORIES) {
      const it = items[cat];
      if (!it) continue;
      compact[cat] = {
        ...it,
        customOverlayUrl:
          it.customOverlayUrl && !it.customOverlayUrl.startsWith("data:")
            ? it.customOverlayUrl
            : undefined,
      };
    }
    localStorage.setItem(
      LOCAL_STORAGE_SELECTIONS_KEY,
      JSON.stringify({ avatar, items: compact })
    );
  } catch {
    // ignore storage quota failures
  }
};

export type CameraViewPreset = "full" | "head" | "torso" | "bottoms" | "shoes";
export type StudioBackdropTheme = "light" | "warm" | "dark";
export type TrialRoomViewMode = "2d" | "ai";
export type OutfitFitStyle = "slim" | "regular" | "relaxed";

export interface FitAdjustment {
  x: number; // percentage shift (-18..18)
  y: number; // percentage shift (-18..18)
  scale: number; // scale multiplier (0.7..1.4)
}

export interface AiTryOnRenderEntry {
  imageDataUrl: string;
  modelUsed: string;
  dressedItemsCount: number;
  createdAt: number;
}

export interface TrialRoomState {
  currentAvatar: AvatarType;
  useCustomPhoto: boolean;
  customUserPhoto: string | null; // Kept strictly in memory (never written to localStorage/DB)
  activeCategory: TryOnCategory;
  searchQuery: string;
  zoomLevel: number;
  viewPreset: CameraViewPreset;
  isFullscreen: boolean;
  studioTheme: StudioBackdropTheme;
  viewMode: TrialRoomViewMode;
  fitStyle: OutfitFitStyle;
  topTucked: boolean;
  selectedItems: SelectedLookItemsMap;
  fitAdjustments: {
    [key in TryOnCategory]?: FitAdjustment;
  };
  aiRenderCache: Record<string, AiTryOnRenderEntry>;
  removedItemNotice: string | null;
  savedLooks: SavedLook[];
  loadingSavedLooks: boolean;
  savedLooksModalOpen: boolean;
  mobileDrawerOpen: boolean;
}

const initialSaved = loadInitialSelections();

const initialState: TrialRoomState = {
  currentAvatar: initialSaved.avatar,
  useCustomPhoto: false,
  customUserPhoto: null,
  activeCategory: "clothing",
  searchQuery: "",
  zoomLevel: 1.0,
  viewPreset: "full",
  isFullscreen: false,
  studioTheme: "light",
  viewMode: "2d",
  fitStyle: "regular",
  topTucked: false,
  selectedItems: initialSaved.items,
  fitAdjustments: {},
  aiRenderCache: {},
  removedItemNotice: null,
  savedLooks: [],
  loadingSavedLooks: false,
  savedLooksModalOpen: false,
  mobileDrawerOpen: false,
};

export const fetchSavedLooks = createAsyncThunk(
  "trialRoom/fetchSavedLooks",
  async (userId: string | undefined) => {
    if (userId) {
      return await fetchUserSavedLooksFromFirestore(userId);
    }
    return getLocalSavedLooks();
  }
);

export const saveCurrentLook = createAsyncThunk(
  "trialRoom/saveCurrentLook",
  async ({
    name,
    userId,
    look,
  }: {
    name: string;
    userId?: string;
    look: SavedLook;
  }) => {
    const finalLook: SavedLook = {
      ...look,
      id: look.id || `look-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: name.trim() || "My Styled Look",
      createdAt: new Date().toISOString(),
      userId,
    };
    await saveUserLookToFirestore(userId || "", finalLook);
    return finalLook;
  }
);

export const deleteSavedLook = createAsyncThunk(
  "trialRoom/deleteSavedLook",
  async ({ lookId, userId }: { lookId: string; userId?: string }) => {
    await deleteUserLookFromFirestore(userId || "", lookId);
    return lookId;
  }
);

export const trialRoomSlice = createSlice({
  name: "trialRoom",
  initialState,
  reducers: {
    setAvatar: (state, action: PayloadAction<AvatarType>) => {
      const newAvatar = action.payload;
      state.useCustomPhoto = false;
      if (newAvatar === state.currentAvatar) return;

      state.currentAvatar = newAvatar;
      const removedNames: string[] = [];
      const updatedItems: SelectedLookItemsMap = { ...state.selectedItems };

      for (const cat of ALL_TRYON_CATEGORIES) {
        const item = updatedItems[cat];
        if (item && item.product) {
          const isCompatible = isProductCompatibleWithAvatar(
            item.product,
            newAvatar as TryOnAvatarGender
          );
          if (!isCompatible) {
            removedNames.push(item.product.name);
            delete updatedItems[cat];
          }
        }
      }

      state.selectedItems = updatedItems;
      state.removedItemNotice =
        removedNames.length > 0
          ? `${removedNames.join(", ")} removed: incompatible with ${newAvatar} model.`
          : null;

      persistSelections(newAvatar, updatedItems);
    },

    setCustomUserPhoto: (state, action: PayloadAction<string | null>) => {
      state.customUserPhoto = action.payload;
      if (action.payload) {
        state.useCustomPhoto = true;
        state.viewMode = "ai";
      } else {
        state.useCustomPhoto = false;
      }
    },

    setUseCustomPhoto: (state, action: PayloadAction<boolean>) => {
      if (action.payload && !state.customUserPhoto) return;
      state.useCustomPhoto = action.payload;
      if (action.payload) {
        state.viewMode = "ai";
      }
    },

    clearRemovedItemNotice: (state) => {
      state.removedItemNotice = null;
    },

    selectItem: (
      state,
      action: PayloadAction<{
        product: ProductItem;
        category?: TryOnCategory;
        color?: string;
        size?: string;
      }>
    ) => {
      const { product, color, size } = action.payload;
      const category = action.payload.category || inferTryOnCategory(product);

      const chosenColor =
        color || (product.colors && product.colors.length > 0 ? product.colors[0].name : undefined);
      const chosenSize =
        size || (product.sizes && product.sizes.length > 0 ? product.sizes[0] : undefined);

      const variantImages = getVariantImages(product, chosenColor);
      const displayImage =
        variantImages.length > 0
          ? variantImages[0]
          : product.images && product.images.length > 0
          ? product.images[0]
          : "";

      state.selectedItems[category] = {
        product,
        category,
        selectedColor: chosenColor,
        selectedSize: chosenSize,
        price: product.price,
        image: displayImage,
      };
      delete state.fitAdjustments[category];
      persistSelections(state.currentAvatar, state.selectedItems);
    },

    updateSelectedItemVariant: (
      state,
      action: PayloadAction<{
        category: TryOnCategory;
        color?: string;
        size?: string;
      }>
    ) => {
      const { category, color, size } = action.payload;
      const current = state.selectedItems[category];
      if (!current) return;

      const newColor = color !== undefined ? color : current.selectedColor;
      const newSize = size !== undefined ? size : current.selectedSize;

      const variantImages = getVariantImages(current.product, newColor);
      const displayImage =
        variantImages.length > 0
          ? variantImages[0]
          : current.product.images && current.product.images.length > 0
          ? current.product.images[0]
          : current.image;

      state.selectedItems[category] = {
        ...current,
        selectedColor: newColor,
        selectedSize: newSize,
        image: displayImage,
      };
      persistSelections(state.currentAvatar, state.selectedItems);
    },

    removeItem: (state, action: PayloadAction<TryOnCategory>) => {
      delete state.selectedItems[action.payload];
      delete state.fitAdjustments[action.payload];
      persistSelections(state.currentAvatar, state.selectedItems);
    },

    setItemOverlay: (
      state,
      action: PayloadAction<{ category: TryOnCategory; overlayUrl: string }>
    ) => {
      const item = state.selectedItems[action.payload.category];
      if (item) {
        item.customOverlayUrl = action.payload.overlayUrl;
      }
    },

    adjustItemFit: (
      state,
      action: PayloadAction<{
        category: TryOnCategory;
        x?: number;
        y?: number;
        scale?: number;
      }>
    ) => {
      const { category, x, y, scale } = action.payload;
      const prev = state.fitAdjustments[category] || { x: 0, y: 0, scale: 1 };
      state.fitAdjustments[category] = {
        x: x !== undefined ? Math.min(20, Math.max(-20, Number(x.toFixed(1)))) : prev.x,
        y: y !== undefined ? Math.min(20, Math.max(-20, Number(y.toFixed(1)))) : prev.y,
        scale:
          scale !== undefined
            ? Math.min(1.45, Math.max(0.65, Number(scale.toFixed(2))))
            : prev.scale,
      };
    },

    resetItemFit: (state, action: PayloadAction<TryOnCategory>) => {
      delete state.fitAdjustments[action.payload];
    },

    setStudioTheme: (state, action: PayloadAction<StudioBackdropTheme>) => {
      state.studioTheme = action.payload;
    },

    setViewMode: (state, action: PayloadAction<TrialRoomViewMode>) => {
      state.viewMode = action.payload;
    },

    setFitStyle: (state, action: PayloadAction<OutfitFitStyle>) => {
      state.fitStyle = action.payload;
    },

    toggleTopTucked: (state) => {
      state.topTucked = !state.topTucked;
    },

    cacheAiRender: (
      state,
      action: PayloadAction<{ key: string; entry: AiTryOnRenderEntry }>
    ) => {
      // Keep max 12 cached renders in memory to protect browser RAM
      const keys = Object.keys(state.aiRenderCache);
      if (keys.length >= 12) {
        const oldestKey = keys.sort(
          (a, b) => state.aiRenderCache[a].createdAt - state.aiRenderCache[b].createdAt
        )[0];
        if (oldestKey) delete state.aiRenderCache[oldestKey];
      }
      state.aiRenderCache[action.payload.key] = action.payload.entry;
    },

    clearLook: (state) => {
      state.selectedItems = {};
      state.fitAdjustments = {};
      state.removedItemNotice = null;
      if (!state.useCustomPhoto) {
        state.viewMode = "2d";
      }
      persistSelections(state.currentAvatar, {});
    },

    loadSavedLook: (state, action: PayloadAction<SavedLook>) => {
      const look = action.payload;
      state.currentAvatar = look.avatarType || "male";
      state.useCustomPhoto = false;
      state.selectedItems = look.items || {};
      state.fitAdjustments = {};
      state.savedLooksModalOpen = false;
      state.removedItemNotice = null;
      persistSelections(state.currentAvatar, state.selectedItems);
    },

    setActiveCategory: (state, action: PayloadAction<TryOnCategory>) => {
      state.activeCategory = action.payload;
    },

    setSearchQuery: (state, action: PayloadAction<string>) => {
      state.searchQuery = action.payload;
    },

    setZoomLevel: (state, action: PayloadAction<number>) => {
      state.zoomLevel = Math.min(Math.max(action.payload, 0.85), 1.85);
    },

    zoomIn: (state) => {
      state.zoomLevel = Math.min(Number((state.zoomLevel + 0.15).toFixed(2)), 1.85);
    },

    zoomOut: (state) => {
      state.zoomLevel = Math.max(Number((state.zoomLevel - 0.15).toFixed(2)), 0.85);
    },

    resetZoom: (state) => {
      state.zoomLevel = 1.0;
    },

    toggleFullscreen: (state) => {
      state.isFullscreen = !state.isFullscreen;
    },

    setFullscreen: (state, action: PayloadAction<boolean>) => {
      state.isFullscreen = action.payload;
    },

    setViewPreset: (state, action: PayloadAction<CameraViewPreset>) => {
      state.viewPreset = action.payload;
      if (action.payload === "full") state.zoomLevel = 1.0;
      else if (action.payload === "torso") state.zoomLevel = 1.35;
      else if (action.payload === "bottoms") state.zoomLevel = 1.35;
      else if (action.payload === "head") state.zoomLevel = 1.65;
      else if (action.payload === "shoes") state.zoomLevel = 1.5;
    },

    setSavedLooksModalOpen: (state, action: PayloadAction<boolean>) => {
      state.savedLooksModalOpen = action.payload;
    },

    setMobileDrawerOpen: (state, action: PayloadAction<boolean>) => {
      state.mobileDrawerOpen = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSavedLooks.pending, (state) => {
        state.loadingSavedLooks = true;
      })
      .addCase(fetchSavedLooks.fulfilled, (state, action) => {
        state.loadingSavedLooks = false;
        state.savedLooks = action.payload;
      })
      .addCase(fetchSavedLooks.rejected, (state) => {
        state.loadingSavedLooks = false;
      })
      .addCase(saveCurrentLook.fulfilled, (state, action) => {
        state.savedLooks = [
          action.payload,
          ...state.savedLooks.filter((l) => l.id !== action.payload.id),
        ];
      })
      .addCase(deleteSavedLook.fulfilled, (state, action) => {
        state.savedLooks = state.savedLooks.filter((l) => l.id !== action.payload);
      });
  },
});

export const {
  setAvatar,
  setCustomUserPhoto,
  setUseCustomPhoto,
  clearRemovedItemNotice,
  selectItem,
  updateSelectedItemVariant,
  removeItem,
  setItemOverlay,
  adjustItemFit,
  resetItemFit,
  setStudioTheme,
  setViewMode,
  setFitStyle,
  toggleTopTucked,
  cacheAiRender,
  clearLook,
  loadSavedLook,
  setActiveCategory,
  setSearchQuery,
  setZoomLevel,
  zoomIn,
  zoomOut,
  resetZoom,
  toggleFullscreen,
  setFullscreen,
  setSavedLooksModalOpen,
  setMobileDrawerOpen,
  setViewPreset,
} = trialRoomSlice.actions;

export default trialRoomSlice.reducer;
