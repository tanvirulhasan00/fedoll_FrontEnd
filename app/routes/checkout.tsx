import React, { useState, useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Route } from "./+types/checkout";
import Topbar from "~/components/main/Home/Topbar";
import Header from "~/components/main/Home/Header";
import Footer from "~/components/main/Home/Footer";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import { clearCart, openCart } from "~/redux/features/cart/cartSlice";
import { trackBeginCheckout, trackPurchase } from "~/lib/analytics";
import { updateUserProfile, setUser } from "~/redux/features/auth/authSlice";
import {
  createOrderInFirestore,
  updateUserProfileInFirestore,
  fetchShippingSettings,
  fetchCouponsFromFirestore,
  fetchPaymentSettings,
  defaultPaymentSettings,
  getOrderById,
  recordCodPaymentInitiated,
  formatPaymentTimestamp,
  loginWithEmail,
  registerWithEmail,
  signInWithGoogle,
  syncUserToFirestore,
  formatAuthError,
  type Order,
  type PaymentMethod,
  type ShippingSettings,
  type PaymentGatewaySettings,
  type CouponItem,
  defaultShippingSettings,
} from "~/firebase";
import {
  ShieldCheckIcon,
  LockClosedIcon,
  TruckIcon,
  CheckCircleIcon,
  ArrowRightIcon,
  UserIcon,
  PhoneIcon,
  EnvelopeIcon,
  MapPinIcon,
  CreditCardIcon,
  BanknotesIcon,
  SparklesIcon,
  DocumentDuplicateIcon,
  ShoppingBagIcon,
  TagIcon,
  PrinterIcon,
  ArrowLeftIcon,
  CheckIcon,
  XMarkIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { Spinner } from "~/components/ui/spinner";
import { getAuthHeaders } from "~/lib/authHeaders";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Secure Checkout & Courier Dispatch | SilkenDrift Atelier" },
    {
      name: "description",
      content:
        "Complete your handcrafted apparel order with nationwide express courier delivery and Cash on Delivery across all 64 districts in Bangladesh.",
    },
  ];
}

const BANGLADESH_DISTRICTS = [
  "Dhaka",
  "Gazipur",
  "Narayanganj",
  "Chattogram",
  "Sylhet",
  "Rajshahi",
  "Khulna",
  "Barishal",
  "Rangpur",
  "Mymensingh",
  "Cumilla",
  "Bogura",
  "Cox's Bazar",
  "Jessore",
  "Kushtia",
  "Tangail",
  "Dinajpur",
  "Feni",
  "Noakhali",
  "Brahmanbaria",
  "Pabna",
  "Jamalpur",
  "Faridpur",
  "Other District",
];

const BANGLADESH_SUBDISTRICTS: Record<string, string[]> = {
  Dhaka: [
    "Savar",
    "Dhamrai",
    "Keraniganj",
    "Dohar",
    "Nawabganj",
    "Uttara",
    "Dhanmondi",
    "Mirpur",
    "Gulshan",
    "Banani",
    "Mohammadpur",
    "Motijheel",
    "Badda",
    "Rampura",
    "Khilgaon",
    "Jatrabari",
    "Tejgaon",
    "Paltan",
  ],
  Gazipur: ["Gazipur Sadar", "Tongi", "Kaliakair", "Kapasia", "Sreepur", "Kaliganj"],
  Narayanganj: ["Narayanganj Sadar", "Siddhirganj", "Fatullah", "Bandar", "Rupganj", "Sonargaon", "Araihazar"],
  Chattogram: ["Agrabad", "Kotwali", "Panchlaish", "Halishahar", "Pahartali", "Hathazari", "Sitakunda", "Patiya", "Raozan", "Mirsharai", "Anwara"],
  Sylhet: ["Sylhet Sadar", "Beanibazar", "Golapganj", "Zakiganj", "Jaintiapur", "Kanaighat", "Companiganj", "Fenchuganj"],
  Rajshahi: ["Boalia", "Motihar", "Rajpara", "Paba", "Bagha", "Charghat", "Durgapur", "Godagari", "Puthia", "Tanore"],
  Khulna: ["Khulna Sadar", "Sonadanga", "Khalishpur", "Daulatpur", "Dumuria", "Batiaghata", "Phultala", "Rupsha"],
  Barishal: ["Barishal Sadar", "Bakerganj", "Babuganj", "Banaripara", "Gaurnadi", "Mehendiganj", "Wazirpur"],
  Rangpur: ["Rangpur Sadar", "Badarganj", "Gangachara", "Kaunia", "Mithapukur", "Pirgachha", "Pirganj", "Taraganj"],
  Mymensingh: ["Mymensingh Sadar", "Bhaluka", "Trishal", "Muktagachha", "Fulbaria", "Gaffargaon", "Gauripur", "Ishwarganj"],
  Cumilla: ["Cumilla Sadar", "Daudkandi", "Chandina", "Debidwar", "Laksam", "Muradnagar", "Burichang", "Chauddagram"],
  Bogura: ["Bogura Sadar", "Sherpur", "Shibganj", "Gabtali", "Kahaloo", "Nandigram", "Sariakandi", "Sonatola"],
  "Cox's Bazar": ["Cox's Bazar Sadar", "Chakaria", "Teknaf", "Ukhia", "Ramu", "Maheshkhali", "Pekua"],
};

export default function CheckoutPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const dispatch = useAppDispatch();
  const { user, isAuthenticated } = useAppSelector((state) => state.auth);
  const { items, totalQuantity, totalAmount } = useAppSelector(
    (state) => state.cart
  );
  const storeSettings = useAppSelector((state) => state.storeSettings?.settings);
  const printIframeRef = useRef<HTMLIFrameElement | null>(null);

  // Dynamic Shipping & Coupon Settings
  const [shippingSettings, setShippingSettings] = useState<ShippingSettings>(defaultShippingSettings);
  const [paymentSettings, setPaymentSettings] = useState<PaymentGatewaySettings>(defaultPaymentSettings);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);

  // Promo Code State
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<CouponItem | null>(null);
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  // Form Fields
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [emailAddress, setEmailAddress] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [district, setDistrict] = useState("Dhaka");
  const [subDistrict, setSubDistrict] = useState("");
  const [cityThana, setCityThana] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cod");
  const [saveAsDefault, setSaveAsDefault] = useState(true);

  // Inline Auth Form (for unauthenticated guests)
  const [authTab, setAuthTab] = useState<"login" | "signup">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [authRememberMe, setAuthRememberMe] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);

  // Optional Sign-In collapsible state (guests can check out directly without signup!)
  const [showOptionalSignIn, setShowOptionalSignIn] = useState(false);

  // Order Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);

  // Persist guest order lookup locally so guest buyers can 1-click re-track later
  const rememberGuestOrder = (ord: Order) => {
    if (typeof window === "undefined") return;
    try {
      const key = "silkendrift_guest_orders";
      const prev = JSON.parse(localStorage.getItem(key) || "[]");
      const list = Array.isArray(prev) ? prev : [];
      const entry = {
        orderNumber: ord.orderNumber,
        phone: ord.customerPhone || ord.shippingAddress?.phoneNumber || "",
        totalAmount: ord.totalAmount,
        createdAt: ord.createdAt || new Date().toISOString(),
      };
      const merged = [
        entry,
        ...list.filter((x: any) => x?.orderNumber !== entry.orderNumber),
      ].slice(0, 10);
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // ignore storage errors
    }
  };

  // Check URL parameters for bKash return callback (supports BOTH Guests via HMAC `rt` token & signed-in users)
  useEffect(() => {
    const paymentStatus = searchParams.get("paymentStatus");
    const orderId = searchParams.get("orderId");
    const receiptToken = searchParams.get("rt");
    const trxID = searchParams.get("trxID");
    const reason = searchParams.get("reason");

    if (orderId && paymentStatus === "success") {
      const loadVerifiedOrder = async (): Promise<Order | null> => {
        if (receiptToken) {
          try {
            const res = await fetch(
              `/api/orders/receipt?orderId=${encodeURIComponent(orderId)}&rt=${encodeURIComponent(receiptToken)}`
            );
            if (res.ok) {
              const payload = await res.json();
              if (payload?.order) return payload.order as Order;
            }
          } catch {
            // fall through to authenticated Firestore lookup
          }
        }
        return getOrderById(orderId);
      };

      loadVerifiedOrder().then((ord) => {
        if (ord) {
          rememberGuestOrder(ord);
          setCompletedOrder(ord);
          dispatch(clearCart());
          toast.success(
            `🎉 bKash Payment Verified! Transaction ID: ${trxID || ord.paymentDetails?.trxID || "Confirmed"}`
          );
        }
      });
    } else if (paymentStatus === "cancelled") {
      toast.info(
        "bKash payment was cancelled. Your reserved items were released. You can retry with bKash or choose Cash on Delivery."
      );
    } else if (paymentStatus === "failed") {
      toast.error(
        `bKash payment was not completed: ${reason || "Transaction was declined."}`
      );
    }
  }, [searchParams, dispatch]);

  // Load Payment settings from Firestore
  useEffect(() => {
    fetchPaymentSettings().then((res) => {
      if (res) setPaymentSettings(res);
    });
  }, []);

  // Check for remembered email from localStorage
  useEffect(() => {
    if (typeof window !== "undefined") {
      const remembered =
        localStorage.getItem("silkendrift_remembered_email") ||
        localStorage.getItem("fedoll_remembered_email");
      if (remembered) {
        setAuthEmail(remembered);
        setAuthRememberMe(true);
      }
    }
  }, []);

  // Load Shipping settings from Firestore (coupons are verified server-side via /api/coupons/validate)
  useEffect(() => {
    fetchShippingSettings()
      .then((shipSettings) => {
        if (shipSettings) setShippingSettings(shipSettings);
      })
      .catch((err) => {
        console.warn("Error fetching checkout shipping settings:", err);
      });
  }, []);

  // Pre-fill fields when customer profile loads
  useEffect(() => {
    if (user) {
      if (user.displayName) setFullName(user.displayName);
      if (user.email) setEmailAddress(user.email);
      if (user.phoneNumber) setPhoneNumber(user.phoneNumber);
      if (user.deliveryAddress) {
        if (user.deliveryAddress.street) setStreetAddress(user.deliveryAddress.street);
        if (user.deliveryAddress.district) setDistrict(user.deliveryAddress.district);
        if (user.deliveryAddress.subDistrict) setSubDistrict(user.deliveryAddress.subDistrict);
        if (user.deliveryAddress.city) setCityThana(user.deliveryAddress.city);
      }
    }
  }, [user]);

  // Calculations
  const isInsideDhaka = useMemo(() => {
    return district.toLowerCase().includes("dhaka") || cityThana.toLowerCase().includes("dhaka");
  }, [district, cityThana]);

  const baseDeliveryFee = useMemo(() => {
    return isInsideDhaka
      ? shippingSettings.standardInsideDhaka || 70
      : shippingSettings.standardOutsideDhaka || 130;
  }, [isInsideDhaka, shippingSettings]);

  // Coupon Discounts: Handles Free Delivery, Custom Delivery Discount (৳), Percentage Off, and Fixed Off
  const { orderDiscount, shippingDiscount, isCouponFreeDelivery } = useMemo(() => {
    if (!appliedCoupon) {
      return { orderDiscount: 0, shippingDiscount: 0, isCouponFreeDelivery: false };
    }

    if (appliedCoupon.discountType === "free_shipping") {
      return {
        orderDiscount: 0,
        shippingDiscount: baseDeliveryFee,
        isCouponFreeDelivery: true,
      };
    }

    if (appliedCoupon.discountType === "shipping_discount") {
      const discount = Math.min(baseDeliveryFee, appliedCoupon.discountAmount || 0);
      return {
        orderDiscount: 0,
        shippingDiscount: discount,
        isCouponFreeDelivery: discount >= baseDeliveryFee,
      };
    }

    if (appliedCoupon.discountType === "fixed_amount") {
      const discount = Math.min(totalAmount, appliedCoupon.discountAmount || 0);
      return {
        orderDiscount: discount,
        shippingDiscount: 0,
        isCouponFreeDelivery: false,
      };
    }

    // Default: percentage
    const percent = appliedCoupon.discountPercent || 0;
    const discount = Math.round((totalAmount * percent) / 100);
    return {
      orderDiscount: discount,
      shippingDiscount: 0,
      isCouponFreeDelivery: false,
    };
  }, [appliedCoupon, baseDeliveryFee, totalAmount]);

  const standardDeliveryFee = Math.max(0, baseDeliveryFee - shippingDiscount);
  const discountAmount = orderDiscount;

  const finalTotalAmount = Math.max(
    0,
    totalAmount - discountAmount + standardDeliveryFee
  );

  // Handle Apply Coupon (server-verified against live Firestore coupons — zero hardcoded client codes)
  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = promoCodeInput.trim().toUpperCase();
    if (!cleanCode) {
      toast.error("Please enter a voucher / promo code.");
      return;
    }

    setApplyingCoupon(true);
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleanCode, subtotal: totalAmount }),
      });
      const data = await res.json();

      if (!res.ok || !data?.success || !data?.coupon) {
        toast.error(data?.error || `Invalid or expired promo code "${cleanCode}".`);
        return;
      }

      const match: CouponItem = data.coupon;
      setAppliedCoupon(match);
      if (match.discountType === "free_shipping") {
        toast.success(`Voucher "${cleanCode}" applied! 100% Free Courier Delivery activated.`);
      } else if (match.discountType === "shipping_discount") {
        toast.success(`Voucher "${cleanCode}" applied! ৳${match.discountAmount} off delivery charges.`);
      } else if (match.discountType === "fixed_amount") {
        toast.success(`Voucher "${cleanCode}" applied! ৳${match.discountAmount} discount activated.`);
      } else {
        toast.success(`Voucher "${cleanCode}" applied! ${match.discountPercent}% discount activated.`);
      }
      setPromoCodeInput("");
    } catch {
      toast.error("Could not validate promo code right now. Please try again.");
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    toast.info("Coupon removed.");
  };

  // Inline Sign-In Handler
  const handleInlineLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword.trim()) {
      toast.error("Please enter email and password.");
      return;
    }
    setAuthLoading(true);
    try {
      const userCredential = await loginWithEmail(
        authEmail.trim(),
        authPassword.trim(),
        authRememberMe
      );
      if (typeof window !== "undefined") {
        if (authRememberMe) {
          localStorage.setItem("fedoll_remembered_email", authEmail.trim());
        } else {
          localStorage.removeItem("fedoll_remembered_email");
        }
      }
      const profile = await syncUserToFirestore(userCredential.user);
      dispatch(
        setUser({
          uid: profile.uid,
          email: profile.email,
          displayName: profile.displayName,
          photoURL: profile.photoURL,
          role: profile.role,
          phoneNumber: profile.phoneNumber,
          deliveryAddress: profile.deliveryAddress,
        })
      );
      toast.success(`Welcome back, ${profile.displayName || profile.email}!`);
    } catch (err: unknown) {
      toast.error(formatAuthError(err) || "Failed to sign in.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Inline Sign-Up Handler
  const handleInlineRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword.trim() || !authName.trim()) {
      toast.error("Please provide your name, email, and password.");
      return;
    }
    setAuthLoading(true);
    try {
      const userCredential = await registerWithEmail(
        authEmail.trim(),
        authPassword.trim(),
        authName.trim()
      );
      const profile = await syncUserToFirestore(userCredential.user, {
        displayName: authName.trim(),
        phoneNumber: authPhone.trim() || undefined,
        role: "customer",
      });
      dispatch(
        setUser({
          uid: profile.uid,
          email: profile.email,
          displayName: profile.displayName,
          photoURL: profile.photoURL,
          role: profile.role,
          phoneNumber: profile.phoneNumber,
        })
      );
      toast.success(`🎉 Customer account created! Welcome, ${profile.displayName}.`);
    } catch (err: unknown) {
      toast.error(formatAuthError(err) || "Registration failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Inline Google Sign-In Handler
  const handleInlineGoogle = async () => {
    setAuthLoading(true);
    try {
      const userCredential = await signInWithGoogle();
      const profile = await syncUserToFirestore(userCredential.user, {
        role: "customer",
      });
      dispatch(
        setUser({
          uid: profile.uid,
          email: profile.email,
          displayName: profile.displayName,
          photoURL: profile.photoURL,
          role: profile.role,
          phoneNumber: profile.phoneNumber,
          deliveryAddress: profile.deliveryAddress,
        })
      );
      toast.success(`Signed in as ${profile.displayName}!`);
    } catch (err: unknown) {
      toast.error(formatAuthError(err) || "Google sign-in cancelled or failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Place Order (Server-authoritative transactional checkout — supports Guest & Signed-in shoppers!)
  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!fullName.trim()) {
      toast.error("Please enter the recipient full name.");
      return;
    }

    const cleanPhone = phoneNumber.replace(/[\s\-()]/g, "").trim();
    if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(cleanPhone)) {
      toast.error("Please enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).");
      return;
    }

    const cleanEmail = (user?.email || emailAddress).trim().toLowerCase();
    if (!isAuthenticated && (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
      toast.error("Please enter a valid email address so we can send your order invoice & tracking updates.");
      return;
    }

    if (!subDistrict.trim()) {
      toast.error("Please enter or select your Sub-district / Upazila.");
      return;
    }

    if (!streetAddress.trim() || streetAddress.trim().length < 5) {
      toast.error("Please enter the complete delivery street address.");
      return;
    }

    const safePaymentMethod: "cod" | "bkash" = paymentMethod === "bkash" ? "bkash" : "cod";

    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const checkoutItems = items.map((it) => {
        const rawId = String(it.productId || it.id);
        return {
          productId: rawId,
          cartItemId: String(it.id),
          quantity: it.quantity,
          size: it.size,
          color: it.color,
        };
      });

      if (safePaymentMethod === "bkash") {
        toast.loading("Securing order & connecting to bKash Gateway...", { id: "bkash-init" });
      }

      trackBeginCheckout(
        items.map((it) => ({
          id: String(it.productId || it.id),
          name: it.name,
          price: it.price,
          quantity: it.quantity,
          variant: [it.color, it.size].filter(Boolean).join(" / ") || undefined,
        })),
        finalTotalAmount,
        appliedCoupon?.code
      );

      const res = await fetch("/api/checkout", {
        method: "POST",
        headers,
        body: JSON.stringify({
          customerName: fullName.trim(),
          customerPhone: cleanPhone,
          customerEmail: cleanEmail,
          streetAddress: streetAddress.trim(),
          city: cityThana.trim() || subDistrict.trim() || district,
          subDistrict: subDistrict.trim(),
          district: district.trim(),
          notes: deliveryNotes.trim(),
          paymentMethod: safePaymentMethod,
          couponCode: appliedCoupon?.code || undefined,
          items: checkoutItems,
        }),
      });

      toast.dismiss("bkash-init");
      const data = await res.json();

      if (!res.ok || !data?.success || !data?.order) {
        throw new Error(data?.error || "Could not complete checkout. Please review your bag and retry.");
      }

      // Save address to signed-in customer profile if requested
      if (saveAsDefault && isAuthenticated && user?.uid) {
        const addressData = {
          street: streetAddress.trim(),
          city: cityThana.trim() || subDistrict.trim() || district,
          subDistrict: subDistrict.trim(),
          district: district.trim(),
        };
        try {
          await updateUserProfileInFirestore(user.uid, {
            phoneNumber: cleanPhone,
            displayName: fullName.trim(),
            deliveryAddress: addressData,
          });
          dispatch(
            updateUserProfile({
              phoneNumber: cleanPhone,
              displayName: fullName.trim(),
              deliveryAddress: addressData,
            })
          );
        } catch (profileErr) {
          console.warn("Could not save address to profile:", profileErr);
        }
      }

      if (safePaymentMethod === "bkash" && data.bkashURL) {
        dispatch(clearCart());
        window.location.href = data.bkashURL;
        return;
      }

      const placedOrder = data.order as Order;
      rememberGuestOrder(placedOrder);
      trackPurchase({
        orderId: placedOrder.orderNumber || placedOrder.id,
        value: placedOrder.totalAmount,
        shipping: placedOrder.shippingFee,
        coupon: appliedCoupon?.code,
        items: placedOrder.items.map((it) => ({
          id: String(it.productId || it.id),
          name: it.name,
          price: it.price,
          quantity: it.quantity,
          variant: [it.color, it.size].filter(Boolean).join(" / ") || undefined,
        })),
      });

      setCompletedOrder(placedOrder);
      dispatch(clearCart());
      toast.success(`Order #${placedOrder.orderNumber} confirmed!`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      toast.dismiss("bkash-init");
      const error = err as Error;
      toast.error(error.message || "Failed to place order. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyTracking = (code: string) => {
    navigator.clipboard.writeText(code);
    toast.success("Tracking number copied to clipboard!");
  };

  const generateReceiptHtml = (order: Order) => {
    const formattedDate = formatPaymentTimestamp(order.createdAt, "Just now");
    const isBkash = order.paymentMethod === "bkash" || !!order.paymentDetails;
    const isPaid = order.paymentStatus === "paid";
    const storeName = storeSettings?.storeName || "SilkenDrift";
    const supportPhone = storeSettings?.contactPhone || "+880 1712-345678";
    const supportEmail = storeSettings?.contactEmail || "support@silkendrift.com";
    const officeAddress = storeSettings?.headquartersAddress || "Sector 3, Uttara Model Town, Dhaka 1230, Bangladesh";

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Receipt - Order #${order.orderNumber}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 15mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #1c1917;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 12px;
      line-height: 1.4;
    }
    .receipt-container {
      max-width: 720px;
      margin: 0 auto;
      padding: 10px;
    }
    .header-table {
      width: 100%;
      border-bottom: 2px solid #1c1917;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .brand-title {
      font-size: 24px;
      font-weight: 900;
      letter-spacing: 2px;
      text-transform: uppercase;
      color: #1c1917;
      margin: 0;
    }
    .brand-sub {
      font-size: 11px;
      color: #57534e;
      margin: 2px 0 0 0;
    }
    .receipt-badge-box {
      text-align: right;
    }
    .receipt-type {
      font-size: 14px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #ea580c;
      margin: 0;
    }
    .order-number {
      font-size: 14px;
      font-weight: 800;
      font-family: monospace;
      margin: 3px 0 0 0;
    }
    .order-date {
      font-size: 11px;
      color: #78716c;
      margin: 2px 0 0 0;
    }
    .info-grid {
      display: table;
      width: 100%;
      margin-bottom: 16px;
    }
    .info-col {
      display: table-cell;
      width: 50%;
      vertical-align: top;
      padding-right: 10px;
    }
    .info-box {
      background: #fafaf9;
      border: 1px solid #e7e5e4;
      border-radius: 8px;
      padding: 10px 12px;
    }
    .box-title {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #78716c;
      margin-bottom: 6px;
      border-bottom: 1px solid #e7e5e4;
      padding-bottom: 3px;
    }
    .info-line {
      margin: 2px 0;
    }
    .payment-box {
      border-radius: 8px;
      padding: 10px 12px;
      margin-bottom: 16px;
      font-size: 11px;
    }
    .bkash-box {
      background: #fdf2f8;
      border: 1.5px solid #fbcfe8;
      color: #831843;
    }
    .cod-box {
      background: #f0fdf4;
      border: 1.5px solid #bbf7d0;
      color: #14532d;
    }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
    }
    .items-table th {
      background: #f5f5f4;
      border-top: 1px solid #d6d3d1;
      border-bottom: 1px solid #d6d3d1;
      padding: 8px 10px;
      text-align: left;
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #44403c;
    }
    .items-table td {
      padding: 8px 10px;
      border-bottom: 1px solid #e7e5e4;
      vertical-align: middle;
    }
    .items-table .num-col {
      text-align: right;
      font-family: monospace;
    }
    .totals-table {
      width: 280px;
      margin-left: auto;
      border-collapse: collapse;
      margin-bottom: 16px;
    }
    .totals-table td {
      padding: 4px 8px;
      font-size: 12px;
    }
    .totals-table .amount {
      text-align: right;
      font-family: monospace;
      font-weight: 700;
    }
    .grand-total-row {
      border-top: 2px solid #1c1917;
      border-bottom: 2px solid #1c1917;
      font-size: 14px !important;
      font-weight: 900 !important;
    }
    .grand-total-row td {
      padding: 8px !important;
    }
    .footer-note {
      text-align: center;
      font-size: 10px;
      color: #78716c;
      border-top: 1px dashed #d6d3d1;
      padding-top: 12px;
      margin-top: 16px;
    }
  </style>
</head>
<body>
  <div class="receipt-container">
    <table class="header-table">
      <tr>
        <td>
          <h1 class="brand-title">${storeName}</h1>
          <p class="brand-sub">Premium Garments &amp; Atelier Fashion</p>
          <p class="brand-sub">${officeAddress} • Tel: ${supportPhone} • ${supportEmail}</p>
        </td>
        <td class="receipt-badge-box">
          <div class="receipt-type">Official Customer Receipt</div>
          <div class="order-number">Order #${order.orderNumber}</div>
          <div class="order-date">${formattedDate}</div>
        </td>
      </tr>
    </table>

    <div class="info-grid">
      <div class="info-col">
        <div class="info-box">
          <div class="box-title">Billed &amp; Shipped To</div>
          <div class="info-line"><strong>${order.shippingAddress.fullName || order.customerName}</strong></div>
          <div class="info-line">Phone: <strong>${order.shippingAddress.phoneNumber}</strong></div>
          <div class="info-line">Email: ${order.customerEmail}</div>
          <div class="info-line">Address: ${[order.shippingAddress.streetAddress, order.shippingAddress.city, order.shippingAddress.subDistrict, order.shippingAddress.district].filter(Boolean).filter((v, i, a) => a.findIndex((x) => x!.toLowerCase() === v!.toLowerCase()) === i).join(", ")}</div>
          ${order.shippingAddress.notes ? `<div class="info-line" style="margin-top:4px; font-style:italic; color:#78716c;">Note: "${order.shippingAddress.notes}"</div>` : ""}
        </div>
      </div>
      <div class="info-col" style="padding-right:0; padding-left:10px;">
        <div class="info-box">
          <div class="box-title">Order &amp; Courier Details</div>
          <div class="info-line">Order Status: <strong style="text-transform:uppercase;">${order.orderStatus}</strong></div>
          <div class="info-line">Consignment Tracking: <strong>${order.trackingNumber}</strong></div>
          <div class="info-line">Courier Service: <strong>${order.courierName && order.courierName !== "Pending Assignment" && order.courierName !== "Unassigned" ? order.courierName : "Atelier Dispatch"}</strong></div>
          <div class="info-line">Estimated Delivery: ${order.estimatedDeliveryDate}</div>
          <div class="info-line">Payment Status: <strong style="text-transform:uppercase; color:${isPaid ? "#059669" : "#d97706"};">${order.paymentStatus} (${order.paymentMethod.toUpperCase()})</strong></div>
        </div>
      </div>
    </div>

    <!-- Payment Verification Banner -->
    ${
      isBkash && order.paymentDetails
        ? `<div class="payment-box bkash-box">
            <table style="width:100%;">
              <tr>
                <td>
                  <strong style="color:#be185d; font-size:12px;">bKash Online Payment Verified (PAID)</strong>
                  <div style="margin-top:3px;">TrxID: <strong style="font-family:monospace; font-size:12px;">${order.paymentDetails.trxID || "Confirmed"}</strong> • Payment ID: <span style="font-family:monospace;">${order.paymentDetails.paymentId}</span></div>
                  <div>Payer Wallet: <strong style="font-family:monospace;">${order.paymentDetails.customerMsisdn || order.customerPhone}</strong> ${order.paymentDetails.isSandbox ? "(Sandbox Test)" : ""}</div>
                </td>
                <td style="text-align:right; font-size:14px; font-weight:900; color:#be185d; font-family:monospace;">
                  ৳${(order.paymentDetails.amount || order.totalAmount).toLocaleString()} BDT
                </td>
              </tr>
            </table>
          </div>`
        : `<div class="payment-box cod-box">
            <table style="width:100%;">
              <tr>
                <td>
                  <strong style="font-size:12px;">Cash on Delivery (COD)</strong>
                  <div style="margin-top:2px;">Amount to collect by delivery courier rider on arrival.</div>
                </td>
                <td style="text-align:right; font-size:14px; font-weight:900; color:#14532d; font-family:monospace;">
                  ৳${order.totalAmount.toLocaleString()} BDT
                </td>
              </tr>
            </table>
          </div>`
    }

    <!-- Items Table -->
    <table class="items-table">
      <thead>
        <tr>
          <th style="width:45%;">Item Description</th>
          <th style="width:15%;">Size</th>
          <th class="num-col" style="width:15%;">Unit Price</th>
          <th class="num-col" style="width:10%;">Qty</th>
          <th class="num-col" style="width:15%;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${order.items
          .map(
            (item) => `
          <tr>
            <td><strong>${item.name}</strong></td>
            <td>${item.size || "Standard"}</td>
            <td class="num-col">৳${item.price.toLocaleString()}</td>
            <td class="num-col">${item.quantity}</td>
            <td class="num-col"><strong>৳${(item.price * item.quantity).toLocaleString()}</strong></td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>

    <!-- Totals Table -->
    <table class="totals-table">
      <tr>
        <td>Subtotal:</td>
        <td class="amount">৳${order.subtotal.toLocaleString()}</td>
      </tr>
      ${
        order.discount > 0
          ? `<tr>
        <td style="color:#059669;">Discount:</td>
        <td class="amount" style="color:#059669;">-৳${order.discount.toLocaleString()}</td>
      </tr>`
          : ""
      }
      <tr>
        <td>Delivery Fee:</td>
        <td class="amount">${order.shippingFee === 0 ? "FREE" : `৳${order.shippingFee}`}</td>
      </tr>
      <tr class="grand-total-row">
        <td>Total:</td>
        <td class="amount" style="color:#ea580c;">৳${order.totalAmount.toLocaleString()}</td>
      </tr>
      <tr>
        <td colspan="2" style="text-align:right; font-size:10px; color:#78716c; padding-top:4px;">
          ${isPaid ? "Paid Online in Full via bKash" : "Payable Cash on Delivery upon inspection"}
        </td>
      </tr>
    </table>

    <div class="footer-note">
      <p style="margin:0 0 3px 0;"><strong>Thank you for choosing ${storeName}!</strong></p>
      <p style="margin:0;">For order tracking or inquiries, visit ${supportEmail} or call ${supportPhone}. 7-day exchange applicable for unused garments with tags intact.</p>
    </div>
  </div>
</body>
</html>`;
  };

  const handlePrintReceipt = () => {
    if (!completedOrder) return;

    try {
      const htmlContent = generateReceiptHtml(completedOrder);
      let iframe = printIframeRef.current;
      if (!iframe) {
        iframe = document.createElement("iframe");
        iframe.style.position = "fixed";
        iframe.style.right = "0";
        iframe.style.bottom = "0";
        iframe.style.width = "0";
        iframe.style.height = "0";
        iframe.style.border = "0";
        document.body.appendChild(iframe);
        printIframeRef.current = iframe;
      }

      const doc = iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(htmlContent);
        doc.close();

        setTimeout(() => {
          iframe?.contentWindow?.focus();
          iframe?.contentWindow?.print();
          toast.success("Printing order receipt...");
        }, 250);
      } else {
        window.print();
      }
    } catch (err) {
      console.warn("Iframe print error, falling back to window.print():", err);
      window.print();
    }
  };

  return (
    <div className="min-h-screen bg-stone-50/60 dark:bg-neutral-950 font-sans text-gray-900 dark:text-neutral-100 flex flex-col selection:bg-orange-500/20 selection:text-orange-900">
      <div className="print:hidden">
        <Topbar />
        <Header />
      </div>

      <main className="flex-1 py-8 sm:py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Breadcrumb / Stepper Navigation */}
          <div className="print:hidden mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-stone-200 dark:border-neutral-800">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400 mb-1">
                <TruckIcon className="size-4" />
                <span>SilkenDrift Nationwide Atelier Logistics</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                {completedOrder ? "Order Receipt & Doorstep Dispatch" : "Dedicated Express Checkout"}
              </h1>
            </div>

            {/* Stepper Indicator */}
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <span className="size-5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-[10px] font-bold">
                  ✓
                </span>
                <span>Bag</span>
              </span>
              <span className="text-gray-300 dark:text-neutral-700">──</span>
              <span
                className={`flex items-center gap-1.5 ${
                  completedOrder
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-orange-600 dark:text-orange-400 font-bold"
                }`}
              >
                <span className="size-5 rounded-full bg-orange-100 dark:bg-orange-950/60 flex items-center justify-center text-[10px] font-bold text-orange-600">
                  {completedOrder ? "✓" : "2"}
                </span>
                <span>Checkout</span>
              </span>
              <span className="text-gray-300 dark:text-neutral-700">──</span>
              <span
                className={`flex items-center gap-1.5 ${
                  completedOrder
                    ? "text-orange-600 dark:text-orange-400 font-bold"
                    : "text-gray-400 dark:text-neutral-500"
                }`}
              >
                <span className="size-5 rounded-full bg-stone-200 dark:bg-neutral-800 flex items-center justify-center text-[10px] font-bold">
                  3
                </span>
                <span>Confirmed</span>
              </span>
            </div>
          </div>

          {/* ======================================================================
              STATE 1: ORDER CONFIRMED RECEIPT SCREEN
              ====================================================================== */}
          {completedOrder ? (
            <div id="order-receipt-print-area" className="max-w-3xl mx-auto bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xl p-6 sm:p-10 space-y-8 print:p-0 print:border-none print:shadow-none print:max-w-none print:dark:bg-white print:dark:text-black">
              <div className="text-center space-y-4">
                <div className="print:hidden size-20 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center ring-8 ring-emerald-50 dark:ring-emerald-950/30 animate-bounce">
                  <CheckCircleIcon className="size-12" />
                </div>

                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-800/60">
                    <ShieldCheckIcon className="size-4" /> Official Registered Customer Order Confirmed
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white pt-2">
                    Thank You, {completedOrder.customerName}!
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-neutral-400 max-w-lg mx-auto">
                    We’ve received your order at our Dhaka atelier. A confirmation copy has been sent to{" "}
                    <strong className="text-gray-900 dark:text-white">
                      {completedOrder.customerEmail}
                    </strong>
                    .
                  </p>
                </div>
              </div>

              {/* Order Info Badge Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-5 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/80 dark:border-neutral-800 text-xs">
                <div>
                  <span className="text-gray-400 text-[11px] uppercase tracking-wider block">
                    Order Number
                  </span>
                  <span className="font-mono font-bold text-base text-gray-900 dark:text-white">
                    {completedOrder.orderNumber}
                  </span>
                </div>

                <div className="sm:text-right">
                  <span className="text-gray-400 text-[11px] uppercase tracking-wider block">
                    Courier Consignment Tracking ID
                  </span>
                  <div className="flex items-center gap-2 sm:justify-end">
                    <span className="font-mono font-bold text-base text-orange-600 dark:text-orange-400">
                      {completedOrder.trackingNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyTracking(completedOrder.trackingNumber)}
                      className="p-1 rounded text-gray-400 hover:text-gray-700 dark:hover:text-white"
                      title="Copy tracking code"
                    >
                      <DocumentDuplicateIcon className="size-4" />
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-stone-200 dark:border-neutral-800">
                  <span className="text-gray-400 text-[11px] uppercase tracking-wider block">
                    Delivery Address
                  </span>
                  <p className="font-semibold text-gray-800 dark:text-neutral-200 mt-0.5">
                    {[
                      completedOrder.shippingAddress.streetAddress,
                      completedOrder.shippingAddress.city,
                      completedOrder.shippingAddress.subDistrict,
                      completedOrder.shippingAddress.district,
                    ]
                      .filter(Boolean)
                      .filter(
                        (v, i, a) =>
                          a.findIndex((x) => x!.toLowerCase() === v!.toLowerCase()) === i
                      )
                      .join(", ")}
                  </p>
                  <p className="text-gray-500 text-[11px]">
                    Phone: {completedOrder.shippingAddress.phoneNumber}
                  </p>
                </div>

                <div className="pt-3 border-t border-stone-200 dark:border-neutral-800 sm:text-right">
                  <span className="text-gray-400 text-[11px] uppercase tracking-wider block">
                    Estimated Doorstep Delivery
                  </span>
                  <p className="font-semibold text-gray-900 dark:text-white mt-0.5">
                    {completedOrder.estimatedDeliveryDate}
                  </p>
                  <p className="text-[11px] mt-0.5">
                    {completedOrder.courierName &&
                    completedOrder.courierName !== "Pending Assignment" &&
                    completedOrder.courierName !== "Unassigned" ? (
                      <span className="text-gray-600 dark:text-neutral-300">
                        Courier:{" "}
                        <strong className="text-gray-900 dark:text-white">
                          {completedOrder.courierName}
                        </strong>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                        <span className="size-1.5 rounded-full bg-amber-500 animate-pulse" />
                        Courier: Assigned after atelier packing
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {/* bKash Payment Details Card */}
              {completedOrder.paymentDetails && (
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-pink-50/80 to-white dark:from-neutral-900 dark:to-neutral-950 border border-pink-200 dark:border-pink-900/60 text-xs space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="size-8 rounded-xl bg-[#E2136E] text-white flex items-center justify-center font-black text-xs font-mono shadow-xs">
                        ৳
                      </div>
                      <div>
                        <h4 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                          <span>bKash Payment Verified</span>
                          <span
                            className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                              completedOrder.paymentDetails.isSandbox
                                ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                                : "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300"
                            }`}
                          >
                            {completedOrder.paymentDetails.isSandbox ? "Sandbox Simulator" : "Live Merchant"}
                          </span>
                        </h4>
                        <span className="text-[10px] text-pink-700 dark:text-pink-400 font-medium">
                          Official bKash Tokenized Checkout (PGW)
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                      <CheckCircleIcon className="size-3.5" />
                      <span>Paid</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-pink-100 dark:border-neutral-800 text-[11px]">
                    <div>
                      <span className="text-gray-400 text-[10px] uppercase font-bold block">
                        Transaction ID (TrxID)
                      </span>
                      <div className="flex items-center gap-1 font-mono font-bold text-gray-900 dark:text-white mt-0.5">
                        <span>{completedOrder.paymentDetails.trxID || "Confirmed"}</span>
                        {completedOrder.paymentDetails.trxID && (
                          <button
                            type="button"
                            onClick={() => copyTracking(completedOrder.paymentDetails!.trxID!)}
                            className="text-stone-400 hover:text-stone-700 dark:hover:text-white p-0.5 cursor-pointer"
                            title="Copy TrxID"
                          >
                            <DocumentDuplicateIcon className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <span className="text-gray-400 text-[10px] uppercase font-bold block">
                        bKash Payment ID
                      </span>
                      <span
                        className="font-mono text-gray-700 dark:text-neutral-300 truncate block mt-0.5"
                        title={completedOrder.paymentDetails.paymentId}
                      >
                        {completedOrder.paymentDetails.paymentId}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 text-[10px] uppercase font-bold block">
                        bKash Wallet
                      </span>
                      <span className="font-mono text-gray-900 dark:text-white font-semibold mt-0.5 block">
                        {completedOrder.paymentDetails.customerMsisdn || completedOrder.customerPhone}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 text-[10px] uppercase font-bold block">
                        Paid Amount
                      </span>
                      <span className="font-mono font-bold text-orange-600 dark:text-orange-400 text-xs mt-0.5 block">
                        ৳{(completedOrder.paymentDetails.amount || completedOrder.totalAmount).toLocaleString()} BDT
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Items Purchased List */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  Garments in this Package ({completedOrder.totalQuantity} items)
                </h3>
                <div className="divide-y divide-stone-100 dark:divide-neutral-800 rounded-2xl border border-stone-200 dark:border-neutral-800 p-2">
                  {completedOrder.items.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between p-3 gap-3">
                      <div className="flex items-center gap-3">
                        {item.image && (
                          <img
                            src={item.image}
                            alt={item.name}
                            className="size-12 rounded-xl object-cover shrink-0 ring-1 ring-stone-200 dark:ring-neutral-700"
                          />
                        )}
                        <div>
                          <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                            {item.name}
                          </h4>
                          <span className="text-[11px] text-gray-400">
                            Size: {item.size || "Standard"} • Qty: {item.quantity}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-gray-900 dark:text-white font-mono">
                        ৳{(item.price * item.quantity).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Financial Totals */}
              <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/80 dark:border-neutral-800 space-y-2 text-xs">
                <div className="flex justify-between text-gray-600 dark:text-neutral-400">
                  <span>Subtotal</span>
                  <span className="font-semibold text-gray-900 dark:text-white font-mono">
                    ৳{completedOrder.subtotal.toLocaleString()}
                  </span>
                </div>
                {completedOrder.discount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span>Discount</span>
                    <span className="font-mono">-৳{completedOrder.discount.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between text-gray-600 dark:text-neutral-400">
                  <span>
                    Delivery (
                    {completedOrder.shippingAddress.district
                      .toLowerCase()
                      .includes("dhaka") ||
                    completedOrder.shippingAddress.city
                      .toLowerCase()
                      .includes("dhaka")
                      ? "Inside Dhaka"
                      : "Outside Dhaka"}
                    )
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-white font-mono">
                    {completedOrder.shippingFee === 0 ? "FREE" : `৳${completedOrder.shippingFee}`}
                  </span>
                </div>
                <div className="pt-2 border-t border-stone-200 dark:border-neutral-800 flex justify-between items-center text-sm font-bold text-gray-900 dark:text-white">
                  <span>Total Amount Paid / COD</span>
                  <span className="text-lg text-orange-600 dark:text-orange-400 font-mono">
                    ৳{completedOrder.totalAmount.toLocaleString()} ({completedOrder.paymentMethod.toUpperCase()})
                  </span>
                </div>
              </div>

              {/* Cancellation Policy Advisory Warning */}
              <div className="print:hidden p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/80 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
                <ExclamationTriangleIcon className="size-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-amber-900 dark:text-amber-200 text-xs">
                      Order Cancellation Advisory
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-900/60 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                      Must Cancel Before Shipped
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-800/90 dark:text-amber-300/80 leading-relaxed">
                    You can cancel this order only while it is in <strong>Placed</strong>, <strong>Confirmed</strong>, or <strong>Processing</strong> status. Once your package reaches <strong>Shipped</strong> status and is handed over to the courier partner, cancellation is strictly closed. If you need to make changes or cancel, please do so promptly from your{" "}
                    <Link
                      to="/profile?tab=orders"
                      className="font-bold underline text-amber-950 dark:text-amber-100 hover:text-orange-600"
                    >
                      Customer Profile Orders
                    </Link>
                    .
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="print:hidden flex flex-col sm:flex-row gap-3 pt-4">
                <Link
                  to={`/track-order?order=${encodeURIComponent(completedOrder.orderNumber)}&phone=${encodeURIComponent(completedOrder.customerPhone || completedOrder.shippingAddress?.phoneNumber || "")}`}
                  className="flex-1 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 transition cursor-pointer text-center"
                >
                  <TruckIcon className="size-4" />
                  <span>Track Courier Live</span>
                </Link>

                {isAuthenticated ? (
                  <Link
                    to="/profile?tab=orders"
                    className="flex-1 py-3 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-gray-900 dark:text-white font-bold text-xs transition cursor-pointer text-center"
                  >
                    <span>View in My Customer Profile</span>
                  </Link>
                ) : (
                  <Link
                    to="/products"
                    className="flex-1 py-3 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-gray-900 dark:text-white font-bold text-xs transition cursor-pointer text-center"
                  >
                    <span>Continue Shopping</span>
                  </Link>
                )}

                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="py-3 px-4 rounded-xl border border-stone-300 dark:border-neutral-700 text-gray-700 dark:text-neutral-300 hover:bg-stone-50 dark:hover:bg-neutral-800 font-semibold text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <PrinterIcon className="size-4" />
                  <span>Print Receipt</span>
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            /* ======================================================================
               STATE 2: EMPTY SHOPPING BAG GUARD
               ====================================================================== */
            <div className="max-w-lg mx-auto py-16 text-center space-y-4 bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-8 shadow-sm">
              <div className="size-16 rounded-full bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center mx-auto">
                <ShoppingBagIcon className="size-8" />
              </div>
              <h2 className="text-xl font-black text-gray-900 dark:text-white">
                Your Shopping Bag is Empty
              </h2>
              <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-sm mx-auto leading-relaxed">
                Before proceeding to checkout, choose your desired garments from our curated collections.
              </p>
              <Link
                to="/products"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition cursor-pointer"
              >
                <span>Explore Garment Collections</span>
                <ArrowRightIcon className="size-4" />
              </Link>
            </div>
          ) : (
            /* ======================================================================
               STATE 3: DEDICATED CHECKOUT MAIN FORM & ORDER SUMMARY
               ====================================================================== */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* LEFT COLUMN: CHECKOUT DETAILS & FORMS (7 COLS) */}
              <div className="lg:col-span-7 space-y-6">
                {/* 1. EXPRESS GUEST CHECKOUT OR OPTIONAL SIGN-IN BANNER */}
                {!isAuthenticated || !user ? (
                  <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="size-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <ShieldCheckIcon className="size-5" />
                        </div>
                        <div>
                          <h2 className="text-sm font-extrabold text-gray-900 dark:text-white">
                            Express Guest Checkout Enabled
                          </h2>
                          <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5 leading-relaxed">
                            Order directly below using your mobile number — no account required. Returning customer? Sign in to auto-fill saved addresses.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowOptionalSignIn((prev) => !prev)}
                        className="px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-bold text-gray-800 dark:text-neutral-200 transition shrink-0 cursor-pointer"
                      >
                        {showOptionalSignIn ? "Hide Sign-In" : "Sign In / Register"}
                      </button>
                    </div>

                    {showOptionalSignIn && (
                      <div className="pt-4 border-t border-stone-200 dark:border-neutral-800 space-y-4">
                        <button
                          type="button"
                          onClick={handleInlineGoogle}
                          disabled={authLoading}
                          className="w-full py-2.5 px-4 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-700 text-xs font-bold text-gray-800 dark:text-neutral-200 transition flex items-center justify-center gap-2 shadow-2xs cursor-pointer disabled:opacity-50"
                        >
                          <svg className="size-4" viewBox="0 0 24 24">
                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                          </svg>
                          <span>1-Click Continue with Google</span>
                        </button>

                        <div className="space-y-4">
                          <div className="flex rounded-xl bg-stone-100 dark:bg-neutral-800 p-1 text-xs">
                            <button
                              type="button"
                              onClick={() => setAuthTab("login")}
                              className={`flex-1 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                                authTab === "login"
                                  ? "bg-white dark:bg-neutral-900 text-gray-900 dark:text-white shadow-xs"
                                  : "text-gray-500 hover:text-gray-900 dark:hover:text-white"
                              }`}
                            >
                              Sign In
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuthTab("signup")}
                              className={`flex-1 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                                authTab === "signup"
                                  ? "bg-white dark:bg-neutral-900 text-gray-900 dark:text-white shadow-xs"
                                  : "text-gray-500 hover:text-gray-900 dark:hover:text-white"
                              }`}
                            >
                              Create Account
                            </button>
                          </div>

                          {authTab === "login" ? (
                            <form onSubmit={handleInlineLogin} className="space-y-3">
                              <input
                                type="email"
                                required
                                value={authEmail}
                                onChange={(e) => setAuthEmail(e.target.value)}
                                placeholder="Email address"
                                className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
                              />
                              <input
                                type="password"
                                required
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                placeholder="Password"
                                className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
                              />
                              <button
                                type="submit"
                                disabled={authLoading}
                                className="w-full py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                              >
                                {authLoading ? <Spinner className="size-4" /> : "Sign In & Auto-Fill"}
                              </button>
                            </form>
                          ) : (
                            <form onSubmit={handleInlineRegister} className="space-y-3">
                              <input
                                type="text"
                                required
                                value={authName}
                                onChange={(e) => setAuthName(e.target.value)}
                                placeholder="Full Name"
                                className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="email"
                                  required
                                  value={authEmail}
                                  onChange={(e) => setAuthEmail(e.target.value)}
                                  placeholder="Email address"
                                  className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
                                />
                                <input
                                  type="tel"
                                  value={authPhone}
                                  onChange={(e) => setAuthPhone(e.target.value)}
                                  placeholder="Phone (e.g. 017...)"
                                  className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
                                />
                              </div>
                              <input
                                type="password"
                                required
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                placeholder="Set Password"
                                className="w-full px-3.5 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
                              />
                              <button
                                type="submit"
                                disabled={authLoading}
                                className="w-full py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                              >
                                {authLoading ? <Spinner className="size-4" /> : "Register & Continue"}
                              </button>
                            </form>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Verified Customer Indicator Bar */
                  <div className="p-4 rounded-3xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="size-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-xs">
                        {user.displayName?.charAt(0) || user.email?.charAt(0).toUpperCase() || "C"}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                            {user.displayName || "SilkenDrift Customer"}
                          </h4>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-200/60 dark:bg-emerald-900/60 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 uppercase">
                            Verified Customer
                          </span>
                        </div>
                        <p className="text-[11px] text-emerald-800/80 dark:text-emerald-400">
                          {user.email} • Saved address loaded
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-1">
                      <ShieldCheckIcon className="size-4" /> Ready to dispatch
                    </span>
                  </div>
                )}

                {/* 2. RECIPIENT & DELIVERY DETAILS FORM */}
                <form id="checkout-main-form" onSubmit={handlePlaceOrder} className="space-y-6">
                  {/* Delivery Address Card */}
                  <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-5">
                    <div className="flex items-center justify-between border-b border-stone-100 dark:border-neutral-800 pb-4">
                      <div className="flex items-center gap-2">
                        <MapPinIcon className="size-5 text-orange-600" />
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                          1. Recipient &amp; Delivery Address
                        </h3>
                      </div>
                      <span className="text-[11px] text-gray-400">64 Districts of Bangladesh</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Full Name */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-800 dark:text-neutral-200 block">
                          Recipient Full Name <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
                          <input
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="e.g. Tanvirul Hasan"
                            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                          />
                        </div>
                      </div>

                      {/* Phone */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-800 dark:text-neutral-200 block">
                          Mobile Phone Number <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <PhoneIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
                          <input
                            type="tel"
                            required
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value)}
                            placeholder="e.g. 01712345678"
                            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Email Address (Shown & Required for Guest Customers Only — Signed-in customers use their account email automatically) */}
                    {!isAuthenticated && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="guest-checkout-email"
                          className="text-xs font-bold text-gray-800 dark:text-neutral-200 block"
                        >
                          Email Address <span className="text-rose-500">*</span>
                          <span className="ml-1.5 font-normal text-[11px] text-gray-500 dark:text-neutral-400">
                            (For automatic order invoice &amp; delivery updates)
                          </span>
                        </label>
                        <div className="relative">
                          <EnvelopeIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
                          <input
                            id="guest-checkout-email"
                            type="email"
                            required
                            autoComplete="email"
                            value={emailAddress}
                            onChange={(e) => setEmailAddress(e.target.value)}
                            placeholder="e.g. customer@gmail.com"
                            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                          />
                        </div>
                      </div>
                    )}

                    {/* Street Address */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-gray-800 dark:text-neutral-200 block">
                        Street Address / House / Road / Apartment / Sector <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={streetAddress}
                        onChange={(e) => setStreetAddress(e.target.value)}
                        placeholder="House #12, Road #4, Sector #3, Uttara, Dhaka"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                      />
                    </div>

                    {/* District, Sub-district (Upazila) & Area */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-800 dark:text-neutral-200 block">
                          District / Division <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={district}
                          onChange={(e) => {
                            setDistrict(e.target.value);
                            setSubDistrict("");
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-semibold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600 cursor-pointer"
                        >
                          {BANGLADESH_DISTRICTS.map((dist) => (
                            <option key={dist} value={dist}>
                              {dist} {dist === "Dhaka" ? "(24-Hour Express)" : ""}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="checkout-subdistrict"
                          className="text-xs font-bold text-gray-800 dark:text-neutral-200 block"
                        >
                          Sub-district / Upazila <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="checkout-subdistrict"
                          type="text"
                          required
                          list="bd-subdistrict-options"
                          value={subDistrict}
                          onChange={(e) => setSubDistrict(e.target.value)}
                          placeholder={
                            district === "Dhaka"
                              ? "e.g. Savar / Uttara / Dhanmondi"
                              : `Enter upazila / thana in ${district}`
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                        />
                        <datalist id="bd-subdistrict-options">
                          {(BANGLADESH_SUBDISTRICTS[district] || []).map((sd) => (
                            <option key={sd} value={sd} />
                          ))}
                        </datalist>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-800 dark:text-neutral-200 block">
                          Area / Neighborhood
                        </label>
                        <input
                          type="text"
                          value={cityThana}
                          onChange={(e) => setCityThana(e.target.value)}
                          placeholder="e.g. Sector 3 / Ashulia / Bazar"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                        />
                      </div>
                    </div>

                    {/* Delivery Instructions */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-gray-800 dark:text-neutral-200 block">
                        Delivery Rider Instructions (Optional)
                      </label>
                      <input
                        type="text"
                        value={deliveryNotes}
                        onChange={(e) => setDeliveryNotes(e.target.value)}
                        placeholder="e.g. Call before arrival / Handover to building reception"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-600"
                      />
                    </div>

                    {/* Save to Profile Checkbox */}
                    <label className="flex items-center gap-2 pt-2 text-xs text-gray-600 dark:text-neutral-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveAsDefault}
                        onChange={(e) => setSaveAsDefault(e.target.checked)}
                        className="size-4 rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                      />
                      <span>Save as default delivery address in my SilkenDrift profile</span>
                    </label>
                  </div>

                  {/* 2. DELIVERY & DISPATCH DETAILS */}
                  <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-4">
                    <div className="flex items-center justify-between border-b border-stone-100 dark:border-neutral-800 pb-4">
                      <div className="flex items-center gap-2">
                        <TruckIcon className="size-5 text-orange-600" />
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                          2. Delivery &amp; Dispatch Details
                        </h3>
                      </div>
                      <span className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 rounded-full border border-orange-200/60 dark:border-orange-900/40">
                        {isInsideDhaka ? "Inside Dhaka District" : "Outside Dhaka District"}
                      </span>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl border border-stone-200 dark:border-neutral-800 bg-stone-50/50 dark:bg-neutral-800/40 space-y-3.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white">
                              Standard Express Doorstep Delivery
                            </span>
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-200/60 dark:border-emerald-800/40">
                              {isInsideDhaka ? "24–48 Hours" : "2–4 Business Days"}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-neutral-400 mt-1">
                            Destination: <span className="font-semibold text-gray-700 dark:text-neutral-200">{district}</span> ({isInsideDhaka ? "Dhaka Metropolitan Area" : "All 64 Districts in Bangladesh"})
                          </p>
                        </div>
                        <div className="sm:text-right">
                          <span className="font-mono text-base font-extrabold text-orange-600 dark:text-orange-400">
                            {standardDeliveryFee === 0 ? "FREE DELIVERY" : `৳${standardDeliveryFee}`}
                          </span>
                          {isCouponFreeDelivery && (
                            <span className="text-[10px] text-emerald-600 block font-semibold">
                              Free delivery voucher applied
                            </span>
                          )}
                          {!isCouponFreeDelivery && shippingDiscount > 0 && (
                            <span className="text-[10px] text-cyan-600 block font-semibold">
                              -৳{shippingDiscount} delivery discount applied
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-stone-200/60 dark:border-neutral-700/60 flex items-start gap-2.5 text-[11px] text-gray-600 dark:text-neutral-300 leading-relaxed">
                        <ShieldCheckIcon className="size-4 text-orange-600 shrink-0 mt-0.5" />
                        <p>
                          <strong>Admin-Assigned Courier Logistics:</strong> Our atelier fulfillment team will assign the most optimal courier partner (e.g. Steadfast Courier, Pathao Express, RedX) best suited for your delivery address upon order verification. You will receive live consignment tracking details via SMS.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 4. PAYMENT METHOD */}
                  <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-4">
                    <div className="flex items-center justify-between border-b border-stone-100 dark:border-neutral-800 pb-4">
                      <div className="flex items-center gap-2">
                        <BanknotesIcon className="size-5 text-orange-600" />
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                          3. Payment Method
                        </h3>
                      </div>
                      <span className="text-[11px] text-emerald-600 font-semibold">
                        100% Safe &amp; Secure
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* Cash on Delivery */}
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("cod")}
                        className={`p-4 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                          paymentMethod === "cod"
                            ? "border-orange-600 bg-orange-50/50 dark:bg-orange-950/20 text-orange-950 dark:text-orange-200 ring-2 ring-orange-600/30"
                            : "border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-gray-700 dark:text-neutral-300 hover:border-stone-400"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs">Cash on Delivery</span>
                          <span className="size-2 rounded-full bg-emerald-500" />
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-snug">
                          Pay cash to rider after verifying your parcel.
                        </p>
                      </button>

                      {/* bKash Official Gateway */}
                      {paymentSettings.bkash.enabled && (
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("bkash")}
                          className={`p-4 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                            paymentMethod === "bkash"
                              ? "border-[#E2136E] bg-pink-50/50 dark:bg-pink-950/20 text-pink-950 dark:text-pink-200 ring-2 ring-[#E2136E]/30"
                              : "border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-gray-700 dark:text-neutral-300 hover:border-pink-300"
                          }`}
                        >
                          <div className="flex items-center justify-between w-full mb-1">
                            <span className="font-bold text-xs flex items-center gap-1.5">
                              <span className="font-black text-[#E2136E] font-mono text-sm tracking-tight">bKash</span>
                              <span>Payment</span>
                            </span>
                            <span
                              className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                                paymentSettings.bkash.isSandbox
                                  ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                                  : "text-[#E2136E] bg-pink-100 dark:bg-pink-950/60"
                              }`}
                            >
                              {paymentSettings.bkash.isSandbox ? "Sandbox" : "Instant"}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-snug">
                            Official bKash OTP &amp; PIN checkout with instant verification.
                          </p>
                        </button>
                      )}

                      {/* Credit/Debit Card */}
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("card")}
                        className={`p-4 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                          paymentMethod === "card"
                            ? "border-orange-600 bg-orange-50/50 dark:bg-orange-950/20 text-orange-950 dark:text-orange-200 ring-2 ring-orange-600/30"
                            : "border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-gray-700 dark:text-neutral-300 hover:border-stone-400"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs">Debit / Credit Card</span>
                          <CreditCardIcon className="size-4 text-blue-600" />
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-snug">
                          Visa, Mastercard, AMEX with 3D Secure OTP.
                        </p>
                      </button>
                    </div>

                    {/* bKash instructions if selected */}
                    {paymentMethod === "bkash" && (
                      <div className="p-4 rounded-2xl bg-pink-50/70 dark:bg-pink-950/25 border border-pink-200 dark:border-pink-900/50 text-xs text-pink-950 dark:text-pink-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="font-bold flex items-center gap-2">
                            <span className="size-2 rounded-full bg-[#E2136E]" />
                            <span>bKash Tokenized Checkout (Online PGW)</span>
                          </div>
                          {paymentSettings.bkash.isSandbox && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                              Developer Sandbox Active
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-pink-900/80 dark:text-pink-300/80 leading-relaxed">
                          You will be redirected to the official bKash secure payment page to authenticate with your bKash mobile number, OTP, and PIN. Your order will be automatically confirmed with a verified TrxID.
                        </p>

                        {paymentSettings.bkash.isSandbox && (
                          <div className="mt-2 p-2.5 rounded-xl bg-white/70 dark:bg-neutral-900/70 border border-pink-200/60 dark:border-pink-900/40 text-[10px] space-y-1 text-gray-700 dark:text-neutral-300 font-mono">
                            <div className="font-sans font-bold text-amber-700 dark:text-amber-400">
                              🧪 Sandbox Test Simulation:
                            </div>
                            <div>Wallet: <strong>01770618575</strong> | OTP: <strong>123456</strong> | PIN: <strong>12121</strong></div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </form>
              </div>

              {/* RIGHT COLUMN: STICKY ORDER SUMMARY & ITEMS (5 COLS) */}
              <div className="lg:col-span-5 sticky top-24 space-y-6">
                <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-6">
                  <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-neutral-800">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                      <ShoppingBagIcon className="size-4 text-orange-600" />
                      <span>Order Summary</span>
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-neutral-800 text-[11px] font-bold text-gray-700 dark:text-neutral-300">
                      {totalQuantity} {totalQuantity === 1 ? "item" : "items"}
                    </span>
                  </div>

                  {/* Garment Items Mini-List */}
                  <div className="max-h-60 overflow-y-auto divide-y divide-stone-100 dark:divide-neutral-800 pr-1 space-y-2">
                    {items.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-3 pt-2">
                        <div className="flex items-center gap-3 min-w-0">
                          {item.image && (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="size-12 rounded-xl object-cover shrink-0 ring-1 ring-stone-200 dark:ring-neutral-700"
                            />
                          )}
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-gray-900 dark:text-white truncate">
                              {item.name}
                            </h4>
                            <span className="text-[11px] text-gray-400 block">
                              Size: {item.size || "Standard"} • Qty: {item.quantity}
                            </span>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-gray-900 dark:text-white font-mono shrink-0">
                          ৳{(item.price * item.quantity).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Doorstep Courier Delivery Banner */}
                  <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/80 dark:border-neutral-800 flex items-center justify-between text-xs text-gray-700 dark:text-neutral-300">
                    <div className="flex items-center gap-2">
                      <TruckIcon className="size-4 text-orange-600 shrink-0" />
                      <span>Standard Doorstep Courier Delivery</span>
                    </div>
                    {isCouponFreeDelivery ? (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-200/60 dark:border-emerald-800/40">
                        FREE DELIVERY
                      </span>
                    ) : shippingDiscount > 0 ? (
                      <span className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/60 px-2.5 py-0.5 rounded-full border border-cyan-200/60 dark:border-cyan-800/40">
                        -৳{shippingDiscount} DELIVERY DISCOUNT
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold text-gray-500 dark:text-neutral-400">
                        {isInsideDhaka ? "৳70 Inside Dhaka" : "৳130 Outside Dhaka"}
                      </span>
                    )}
                  </div>

                  {/* Promo Code Form */}
                  <div className="space-y-2">
                    {appliedCoupon ? (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <TagIcon className="size-4 text-emerald-600" />
                          <span className="font-bold text-emerald-900 dark:text-emerald-200">
                            {appliedCoupon.code} (
                            {appliedCoupon.discountType === "free_shipping"
                              ? "100% FREE DELIVERY"
                              : appliedCoupon.discountType === "shipping_discount"
                              ? `-৳${appliedCoupon.discountAmount} Delivery`
                              : appliedCoupon.discountType === "fixed_amount"
                              ? `-৳${appliedCoupon.discountAmount}`
                              : `-${appliedCoupon.discountPercent}%`}
                            )
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleRemoveCoupon}
                          className="text-xs text-rose-600 hover:underline font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleApplyCoupon} className="flex gap-2">
                        <input
                          id="checkout-promo-input"
                          type="text"
                          value={promoCodeInput}
                          onChange={(e) => setPromoCodeInput(e.target.value)}
                          placeholder="Promo code (e.g. FREEDELIVERY or SILKENDRIFT2026)"
                          className="flex-1 px-3 py-2 text-xs rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-gray-900 dark:text-white uppercase font-mono font-semibold focus:outline-none focus:ring-1 focus:ring-orange-600"
                        />
                        <button
                          id="checkout-apply-promo-btn"
                          type="submit"
                          disabled={applyingCoupon}
                          className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold hover:bg-orange-600 dark:hover:bg-orange-500 dark:hover:text-white transition cursor-pointer disabled:opacity-50"
                        >
                          {applyingCoupon ? <Spinner className="size-3.5" /> : "Apply"}
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Financial Breakdown */}
                  <div className="pt-2 border-t border-stone-100 dark:border-neutral-800 space-y-2 text-xs">
                    <div className="flex justify-between text-gray-600 dark:text-neutral-400">
                      <span>Items Subtotal</span>
                      <span className="font-bold text-gray-900 dark:text-white font-mono">
                        ৳{totalAmount.toLocaleString()}
                      </span>
                    </div>

                    {discountAmount > 0 && (
                      <div className="flex justify-between text-emerald-600 font-semibold">
                        <span>Voucher Discount</span>
                        <span className="font-mono">-৳{discountAmount.toLocaleString()}</span>
                      </div>
                    )}

                    <div className="flex justify-between text-gray-600 dark:text-neutral-400">
                      <span>Delivery ({isInsideDhaka ? "Inside Dhaka" : "Outside Dhaka"})</span>
                      <span className="font-bold text-gray-900 dark:text-white font-mono">
                        {standardDeliveryFee === 0 ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">FREE</span>
                        ) : shippingDiscount > 0 ? (
                          <>
                            <span className="line-through text-gray-400 mr-1.5 font-normal">
                              ৳{baseDeliveryFee}
                            </span>
                            <span>৳{standardDeliveryFee}</span>
                          </>
                        ) : (
                          `৳${standardDeliveryFee}`
                        )}
                      </span>
                    </div>

                    <div className="pt-3 border-t border-stone-200 dark:border-neutral-800 flex justify-between items-center text-sm font-black text-gray-900 dark:text-white">
                      <span>Total Amount Payable</span>
                      <span className="text-xl text-orange-600 dark:text-orange-400 font-mono">
                        ৳{finalTotalAmount.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Submit Order Button (triggers #checkout-main-form) */}
                  <button
                    type="submit"
                    form="checkout-main-form"
                    disabled={isSubmitting}
                    className={`w-full py-4 px-4 rounded-2xl active:scale-98 disabled:opacity-50 text-white font-black text-sm shadow-lg transition flex items-center justify-center gap-2 cursor-pointer ${
                      paymentMethod === "bkash"
                        ? "bg-[#E2136E] hover:bg-[#C2105D] shadow-pink-600/30"
                        : "bg-orange-600 hover:bg-orange-700 shadow-orange-600/30"
                    }`}
                  >
                    {isSubmitting ? (
                      <>
                        <Spinner className="size-4 text-white animate-spin" />
                        <span>
                          {paymentMethod === "bkash"
                            ? "Connecting to bKash Gateway..."
                            : "Securing Order & Generating Tracking..."}
                        </span>
                      </>
                    ) : (
                      <>
                        {paymentMethod === "bkash" ? (
                          <>
                            <span className="font-bold text-white text-base font-mono">৳</span>
                            <span>Pay with bKash • ৳{finalTotalAmount.toLocaleString()}</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheckIcon className="size-5" />
                            <span>Confirm &amp; Place Order • ৳{finalTotalAmount.toLocaleString()}</span>
                          </>
                        )}
                      </>
                    )}
                  </button>

                  {/* Trust Guarantees */}
                  <div className="pt-4 border-t border-stone-100 dark:border-neutral-800 grid grid-cols-3 gap-2 text-center text-[10px] text-gray-500 dark:text-neutral-400 font-medium">
                    <div className="p-2 rounded-xl bg-stone-50 dark:bg-neutral-800/40">
                      <span className="block font-bold text-gray-800 dark:text-neutral-200">7-Day</span>
                      Size Exchange
                    </div>
                    <div className="p-2 rounded-xl bg-stone-50 dark:bg-neutral-800/40">
                      <span className="block font-bold text-gray-800 dark:text-neutral-200">COD</span>
                      Open Box Check
                    </div>
                    <div className="p-2 rounded-xl bg-stone-50 dark:bg-neutral-800/40">
                      <span className="block font-bold text-gray-800 dark:text-neutral-200">256-Bit</span>
                      Encrypted
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <div className="print:hidden">
        <Footer />
      </div>
    </div>
  );
}
