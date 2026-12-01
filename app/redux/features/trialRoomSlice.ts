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
  type AvatarType,
  type SelectedLookItem,
  type SavedLook,
  fetchUserSavedLooksFromFirestore,
  saveUserLookToFirestore,
  deleteUserLookFromFirestore,
  getLocalSavedLooks,
} from "~/firebase";

const LOCAL_STORAGE_SELECTIONS_KEY = "fedoll_trial_room_selections_v3";

interface SavedSelections {
  avatar: AvatarType;
  items: {
    clothing?: SelectedLookItem;
    shoes?: SelectedLookItem;
    glasses?: SelectedLookItem;
    cap?: SelectedLookItem;
  };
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

const persistSelections = (avatar: AvatarType, items: SavedSelections["items"]) => {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      LOCAL_STORAGE_SELECTIONS_KEY,
      JSON.stringify({ avatar, items })
    );
  } catch {
    // ignore
  }
};

export type CameraViewPreset = "full" | "torso" | "head" | "shoes";

export interface FitAdjustment {
  x: number; // percentage shift (-15..15)
  y: number; // percentage shift (-15..15)
  scale: number; // scale multiplier (0.75..1.35)
}

export type OverlayFitMode = "studio" | "photo";

export interface TrialRoomState {
  currentAvatar: AvatarType;
  activeCategory: TryOnCategory;
  searchQuery: string;
  zoomLevel: number;
  viewPreset: CameraViewPreset;
  hotspotsVisible: boolean;
  isFullscreen: boolean;
  studioTheme: "light" | "dark";
  selectedItems: {
    clothing?: SelectedLookItem;
    shoes?: SelectedLookItem;
    glasses?: SelectedLookItem;
    cap?: SelectedLookItem;
  };
  fitAdjustments: {
    [key in TryOnCategory]?: FitAdjustment;
  };
  fitModes: {
    [key in TryOnCategory]?: OverlayFitMode;
  };
  removedItemNotice: string | null;
  savedLooks: SavedLook[];
  loadingSavedLooks: boolean;
  savedLooksModalOpen: boolean;
  mobileDrawerOpen: boolean;
}

const initialSaved = loadInitialSelections();

const initialState: TrialRoomState = {
  currentAvatar: initialSaved.avatar,
  activeCategory: "clothing",
  searchQuery: "",
  zoomLevel: 1.0,
  viewPreset: "full",
  hotspotsVisible: false,
  isFullscreen: false,
  studioTheme: "light",
  selectedItems: initialSaved.items,
  fitAdjustments: {},
  fitModes: {},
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
      const previousAvatar = state.currentAvatar;
      if (newAvatar === previousAvatar) return;

      state.currentAvatar = newAvatar;
      const removedNames: string[] = [];
      const updatedItems = { ...state.selectedItems };

      const categories: TryOnCategory[] = ["clothing", "shoes", "glasses", "cap"];
      for (const cat of categories) {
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
      if (removedNames.length > 0) {
        state.removedItemNotice = `${removedNames.join(", ")} removed: incompatible with ${newAvatar} model.`;
      } else {
        state.removedItemNotice = null;
      }

      persistSelections(newAvatar, updatedItems);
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

      // Resolve preferred color and size
      const chosenColor =
        color || (product.colors && product.colors.length > 0 ? product.colors[0].name : undefined);
      const chosenSize =
        size || (product.sizes && product.sizes.length > 0 ? product.sizes[0] : undefined);

      // Resolve display image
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
      delete state.fitModes[category];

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
      delete state.fitModes[action.payload];
      persistSelections(state.currentAvatar, state.selectedItems);
    },

    setItemOverlay: (
      state,
      action: PayloadAction<{ category: TryOnCategory; overlayUrl: string }>
    ) => {
      const item = state.selectedItems[action.payload.category];
      if (item) {
        item.customOverlayUrl = action.payload.overlayUrl;
        persistSelections(state.currentAvatar, state.selectedItems);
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
        x: x !== undefined ? Math.min(18, Math.max(-18, Number(x.toFixed(1)))) : prev.x,
        y: y !== undefined ? Math.min(18, Math.max(-18, Number(y.toFixed(1)))) : prev.y,
        scale:
          scale !== undefined
            ? Math.min(1.4, Math.max(0.7, Number(scale.toFixed(2))))
            : prev.scale,
      };
    },

    resetItemFit: (state, action: PayloadAction<TryOnCategory>) => {
      delete state.fitAdjustments[action.payload];
    },

    setItemFitMode: (
      state,
      action: PayloadAction<{ category: TryOnCategory; mode: OverlayFitMode }>
    ) => {
      state.fitModes[action.payload.category] = action.payload.mode;
    },

    setStudioTheme: (state, action: PayloadAction<"light" | "dark">) => {
      state.studioTheme = action.payload;
    },

    clearLook: (state) => {
      state.selectedItems = {};
      state.fitAdjustments = {};
      state.fitModes = {};
      state.removedItemNotice = null;
      persistSelections(state.currentAvatar, {});
    },

    loadSavedLook: (state, action: PayloadAction<SavedLook>) => {
      const look = action.payload;
      state.currentAvatar = look.avatarType || "male";
      state.selectedItems = look.items || {};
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
      // Also adjust zoom level according to preset
      if (action.payload === "full") state.zoomLevel = 1.0;
      else if (action.payload === "torso") state.zoomLevel = 1.35;
      else if (action.payload === "head") state.zoomLevel = 1.6;
      else if (action.payload === "shoes") state.zoomLevel = 1.45;
    },

    toggleHotspots: (state) => {
      state.hotspotsVisible = !state.hotspotsVisible;
    },

    setHotspotsVisible: (state, action: PayloadAction<boolean>) => {
      state.hotspotsVisible = action.payload;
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
      // fetchSavedLooks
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
      // saveCurrentLook
      .addCase(saveCurrentLook.fulfilled, (state, action) => {
        state.savedLooks = [
          action.payload,
          ...state.savedLooks.filter((l) => l.id !== action.payload.id),
        ];
      })
      // deleteSavedLook
      .addCase(deleteSavedLook.fulfilled, (state, action) => {
        state.savedLooks = state.savedLooks.filter((l) => l.id !== action.payload);
      });
  },
});

export const {
  setAvatar,
  clearRemovedItemNotice,
  selectItem,
  updateSelectedItemVariant,
  removeItem,
  setItemOverlay,
  adjustItemFit,
  resetItemFit,
  setItemFitMode,
  setStudioTheme,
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
  toggleHotspots,
  setHotspotsVisible,
} = trialRoomSlice.actions;

export default trialRoomSlice.reducer;
