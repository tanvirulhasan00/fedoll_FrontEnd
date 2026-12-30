import React, { useEffect } from "react";
import Topbar from "~/components/main/Home/Topbar";
import Header from "~/components/main/Home/Header";
import Footer from "~/components/main/Home/Footer";
import HeroSlider from "~/components/main/Home/HeroSlider";
import ValuePropsStrip from "~/components/main/Home/ValuePropsStrip";
import FeaturedCategories from "~/components/main/Home/FeaturedCategories";
import ProductShowcase from "~/components/main/Home/ProductShowcase";
import SpotlightSection from "~/components/main/Home/SpotlightSection";
import TestimonialsSection from "~/components/main/Home/TestimonialsSection";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  fetchHomeData,
  setHomeProducts,
  pruneWishlistWithLiveProductIds,
} from "~/redux/features/homeSlice";
import {
  fetchProducts,
  fetchProductCategories,
  setProducts,
  setProductCategories,
} from "~/redux/features/productSlice";
import type { ProductCategoryItem, ProductItem } from "~/firebase";

interface HomeProps {
  initialProducts?: ProductItem[];
  initialCategories?: ProductCategoryItem[];
}

const Home: React.FC<HomeProps> = ({
  initialProducts = [],
  initialCategories = [],
}) => {
  const dispatch = useAppDispatch();
  const products = useAppSelector((state) => state.products.items);

  // Hydrate Redux store immediately from SSR loader data to prevent empty loading flash
  useEffect(() => {
    if (initialProducts.length > 0) {
      dispatch(setProducts(initialProducts));
      dispatch(setHomeProducts(initialProducts));
    }
    if (initialCategories.length > 0) {
      dispatch(setProductCategories(initialCategories));
    }
  }, [initialProducts, initialCategories, dispatch]);

  useEffect(() => {
    // Load dynamic storefront banners/testimonials once per visit (zero continuous Firestore listeners)
    dispatch(fetchHomeData());
    if (initialProducts.length === 0) {
      dispatch(fetchProducts());
    }
    if (initialCategories.length === 0) {
      dispatch(fetchProductCategories());
    }
  }, [dispatch, initialProducts.length, initialCategories.length]);

  useEffect(() => {
    if (products.length > 0) {
      dispatch(pruneWishlistWithLiveProductIds(products.map((p) => p.id)));
    }
  }, [products, dispatch]);

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans selection:bg-orange-500 selection:text-white transition-colors duration-200">
      <Topbar />
      <Header />

      <main className="flex-1">
        <HeroSlider />
        <ValuePropsStrip />
        <FeaturedCategories />
        <ProductShowcase />
        <SpotlightSection />
        <TestimonialsSection />
      </main>

      <Footer />
    </div>
  );
};

export default Home;
