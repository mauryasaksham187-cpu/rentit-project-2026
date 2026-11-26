'use client';

import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
  Camera,
  Plus,
  Trash2,
  Sparkles,
  ShieldCheck,
  MapPin,
  Info,
  ArrowRight,
  Loader2,
  IndianRupee,
  Clock,
  PackageCheck,
  Sliders,
  Check,
  Star,
  Layers,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getCategories } from '@/lib/supabase/marketplace';
import {
  createListing,
  uploadListingImage,
  validateImageFile,
} from '@/lib/supabase/listings';
import { GURUGRAM_NEIGHBORHOODS, CONDITIONS } from '@/constants/config';
import Badge from '@/components/ui/Badge';

function ListItemContent() {
  const router = useRouter();

  // Auth & Session State
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Categories
  const [categories, setCategories] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(true);

  // Form Fields
  const [title, setTitle] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [condition, setCondition] = useState('Like New');

  // Pricing Fields
  const [dailyPrice, setDailyPrice] = useState('');
  const [weeklyPrice, setWeeklyPrice] = useState('');
  const [monthlyPrice, setMonthlyPrice] = useState('');
  const [securityDeposit, setSecurityDeposit] = useState('');

  // Location Fields
  const [area, setArea] = useState('Sector 29');
  const [customArea, setCustomArea] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [pickupInstructions, setPickupInstructions] = useState('');

  // Rental Duration & Policy
  const [minDays, setMinDays] = useState(1);
  const [maxDays, setMaxDays] = useState(30);
  const [cancellationPolicy, setCancellationPolicy] = useState(
    'Free cancellation up to 24 hours before pickup'
  );

  // Details: Highlights, Box Contents, Specifications
  const [highlights, setHighlights] = useState([]);
  const [highlightInput, setHighlightInput] = useState('');

  const [boxContents, setBoxContents] = useState([]);
  const [boxInput, setBoxInput] = useState('');

  const [specs, setSpecs] = useState([]);
  const [specKey, setSpecKey] = useState('');
  const [specVal, setSpecVal] = useState('');

  // Images State
  // { id, file, previewUrl, isPrimary }
  const [images, setImages] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState('');
  const [formError, setFormError] = useState(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [createdListing, setCreatedListing] = useState(null);

  // Active form section tab for smooth scrolling / progress
  const [activeTab, setActiveTab] = useState('basic');

  // 1. Check Authentication on Mount
  useEffect(() => {
    const supabase = createClient();

    const verifySession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session?.user) {
          setUser(session.user);
        } else {
          setUser(null);
        }
      } catch (err) {
        console.error('Session check error:', err);
      } finally {
        setAuthLoading(false);
      }
    };

    verifySession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setUser(session.user);
      } else {
        setUser(null);
      }
      setAuthLoading(false);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // 2. Load Categories
  useEffect(() => {
    let isMounted = true;
    async function loadCats() {
      try {
        const data = await getCategories();
        if (isMounted) {
          setCategories(data);
          if (data && data.length > 0 && !categoryId) {
            setCategoryId(data[0].id.toString());
          }
        }
      } catch (err) {
        console.error('Failed to load categories:', err);
      } finally {
        if (isMounted) setLoadingCategories(false);
      }
    }
    loadCats();
    return () => {
      isMounted = false;
    };
  }, [categoryId]);

  // Handle Drag & Drop
  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const addFiles = useCallback(
    (newFiles) => {
      setFormError(null);
      const validImages = [];

      for (const file of newFiles) {
        const validationError = validateImageFile(file);
        if (validationError) {
          setFormError(validationError);
          continue;
        }

        const previewUrl = URL.createObjectURL(file);
        validImages.push({
          id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          file,
          previewUrl,
          isPrimary: images.length === 0 && validImages.length === 0, // First image is default primary
        });
      }

      if (validImages.length > 0) {
        setImages((prev) => {
          const updated = [...prev, ...validImages];
          // Ensure at least one is primary
          if (!updated.some((img) => img.isPrimary)) {
            updated[0].isPrimary = true;
          }
          return updated;
        });
      }
    },
    [images]
  );

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        addFiles(Array.from(e.dataTransfer.files));
      }
    },
    [addFiles]
  );

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
    }
  };

  const removeImage = (idToRemove) => {
    setImages((prev) => {
      const filtered = prev.filter((img) => img.id !== idToRemove);
      // If removed was primary, make the first remaining image primary
      if (filtered.length > 0 && !filtered.some((img) => img.isPrimary)) {
        filtered[0].isPrimary = true;
      }
      return filtered;
    });
  };

  const setPrimaryImage = (idToMakePrimary) => {
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        isPrimary: img.id === idToMakePrimary,
      }))
    );
  };

  // Dynamic Item Helpers: Highlights
  const addHighlight = () => {
    const text = highlightInput.trim();
    if (text && !highlights.includes(text)) {
      setHighlights([...highlights, text]);
      setHighlightInput('');
    }
  };

  const removeHighlight = (idx) => {
    setHighlights(highlights.filter((_, i) => i !== idx));
  };

  // Dynamic Item Helpers: Box Contents
  const addBoxItem = () => {
    const text = boxInput.trim();
    if (text && !boxContents.includes(text)) {
      setBoxContents([...boxContents, text]);
      setBoxInput('');
    }
  };

  const removeBoxItem = (idx) => {
    setBoxContents(boxContents.filter((_, i) => i !== idx));
  };

  // Dynamic Item Helpers: Specs
  const addSpec = () => {
    const key = specKey.trim();
    const val = specVal.trim();
    if (key && val) {
      setSpecs([...specs, { key, value: val }]);
      setSpecKey('');
      setSpecVal('');
    }
  };

  const removeSpec = (idx) => {
    setSpecs(specs.filter((_, i) => i !== idx));
  };

  // Auto-calculated pricing suggestions
  const suggestedWeekly = dailyPrice && parseInt(dailyPrice, 10) > 0 ? Math.round(parseInt(dailyPrice, 10) * 5.5) : '';
  const suggestedMonthly = dailyPrice && parseInt(dailyPrice, 10) > 0 ? Math.round(parseInt(dailyPrice, 10) * 20) : '';

  // Form Submit Handler
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);

    // Client-side validation checks
    if (!user) {
      router.push('/login?redirect=/list-item');
      return;
    }

    if (title.trim().length < 5) {
      setFormError('Item title must be at least 5 characters long.');
      setActiveTab('basic');
      return;
    }

    if (description.trim().length < 20) {
      setFormError('Detailed description must be at least 20 characters long to help renters.');
      setActiveTab('basic');
      return;
    }

    if (!categoryId) {
      setFormError('Please select a valid category for your item.');
      setActiveTab('basic');
      return;
    }

    if (images.length === 0) {
      setFormError('Please upload at least 1 image of your item.');
      setActiveTab('media');
      return;
    }

    const dPrice = parseInt(dailyPrice, 10);
    if (isNaN(dPrice) || dPrice <= 0) {
      setFormError('Please enter a valid daily rental price greater than ₹0.');
      setActiveTab('pricing');
      return;
    }

    const effectiveArea = area === 'Other' ? customArea.trim() : area;
    if (!effectiveArea) {
      setFormError('Please specify your locality in Gurugram.');
      setActiveTab('location');
      return;
    }

    setIsSubmitting(true);
    setSubmitProgress('Preparing images...');

    try {
      const listingDraftId = `draft_${Date.now()}`;
      const uploadedImages = [];

      // 1. Upload Images to Supabase Storage
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        setSubmitProgress(`Uploading image ${i + 1} of ${images.length}...`);

        const { storagePath, publicUrl } = await uploadListingImage(
          img.file,
          user.id,
          listingDraftId
        );

        uploadedImages.push({
          storagePath,
          publicUrl,
          isPrimary: img.isPrimary,
          displayOrder: i,
          altText: title.trim(),
        });
      }

      setSubmitProgress('Creating listing and submitting for admin review...');

      // Convert specs array to JSON object
      const specsObject = {};
      specs.forEach((item) => {
        if (item.key && item.value) {
          specsObject[item.key] = item.value;
        }
      });

      // 2. Submit Listing to Database
      const result = await createListing({
        listingData: {
          title,
          tagline,
          description,
          category_id: categoryId,
          condition,
          daily_price: dPrice,
          weekly_price: weeklyPrice ? parseInt(weeklyPrice, 10) : null,
          monthly_price: monthlyPrice ? parseInt(monthlyPrice, 10) : null,
          security_deposit: securityDeposit ? parseInt(securityDeposit, 10) : 0,
          area: effectiveArea,
          postal_code: postalCode.trim() || null,
          min_rental_days: parseInt(minDays, 10) || 1,
          max_rental_days: parseInt(maxDays, 10) || 30,
          cancellation_policy: cancellationPolicy,
          highlights,
          specs: specsObject,
          box_contents: boxContents,
        },
        images: uploadedImages,
      });

      setCreatedListing(result.listing);
      setIsSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Submission failed:', err);
      setFormError(err.message || 'Failed to submit listing. Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
      setSubmitProgress('');
    }
  };

  // ── Render: Auth Loading State ──
  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center py-20 px-4">
        <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
        <p className="text-sm font-semibold text-[#5C4D44]">Verifying your host account...</p>
      </div>
    );
  }

  // ── Render: Not Logged In Auth Gate ──
  if (!user) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center py-16 px-4 sm:px-6">
        <div className="max-w-md w-full rounded-3xl border border-[#F4DDD0] bg-white p-8 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-6">
            <Camera className="h-8 w-8" />
          </div>

          <Badge variant="amber" className="mb-3">
            Authentication Required
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-[#231C18] sm:text-3xl">
            List Your Item on RentIt
          </h1>
          <p className="mt-3 text-sm text-[#7E6C61] leading-relaxed">
            Sign in with your verified account to list your equipment, earn daily rental income, and join Gurugram&apos;s trusted rental community.
          </p>

          <div className="mt-8 space-y-3">
            <Link
              href="/login?redirect=/list-item"
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#E07A5F] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] transition-all cursor-pointer"
            >
              Sign In to Continue
              <ArrowRight className="h-4 w-4" />
            </Link>

            <Link
              href="/register?role=host"
              className="flex w-full items-center justify-center gap-2 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] py-3 text-sm font-semibold text-[#5C4D44] hover:bg-[#F4DDD0] transition-colors"
            >
              Create Host Account
            </Link>
          </div>

          <div className="mt-8 pt-6 border-t border-[#F4DDD0] flex items-center justify-center gap-2 text-xs text-[#8A776D]">
            <ShieldCheck className="h-4 w-4 text-[#E07A5F]" />
            <span>Protected by RentIt TrustShield Escrow</span>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: Submission Success Confirmation Screen ──
  if (isSubmitted && createdListing) {
    const selectedCategory = categories.find((c) => c.id === createdListing.category_id);

    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:py-20 animate-fade-in">
        <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-10 shadow-xl">
          {/* Header Banner */}
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-4 shadow-xs">
              <CheckCircle2 className="h-10 w-10" />
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1 text-xs font-bold text-amber-800 mb-3">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              Listing Status: Pending Review
            </span>

            <h1 className="text-2xl font-bold tracking-tight text-[#231C18] sm:text-3xl">
              Your item has been submitted!
            </h1>
            <p className="mt-3 text-sm sm:text-base text-[#7E6C61] max-w-lg mx-auto leading-relaxed">
              Your listing is now waiting for admin approval. Once approved, it will automatically become visible to renters on RentIt in Gurugram.
            </p>
          </div>

          {/* Item Preview Card */}
          <div className="mt-8 rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC]/60 p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
              <div className="relative h-32 w-32 sm:h-36 sm:w-36 shrink-0 overflow-hidden rounded-xl border border-[#F4DDD0] bg-white shadow-2xs">
                {createdListing.primary_image_url ? (
                  <Image
                    src={createdListing.primary_image_url}
                    alt={createdListing.title}
                    fill
                    className="object-cover"
                    sizes="144px"
                    unoptimized
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#8A776D]">
                    <Camera className="h-8 w-8" />
                  </div>
                )}
              </div>

              <div className="flex-1 text-center sm:text-left min-w-0">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1.5">
                  <span className="rounded-md bg-white border border-[#F4DDD0] px-2 py-0.5 text-[11px] font-semibold text-[#5C4D44]">
                    {selectedCategory?.name || 'Equipment'}
                  </span>
                  <span className="rounded-md bg-white border border-[#F4DDD0] px-2 py-0.5 text-[11px] font-semibold text-[#5C4D44]">
                    {createdListing.condition}
                  </span>
                </div>

                <h3 className="text-base sm:text-lg font-bold text-[#231C18] truncate">
                  {createdListing.title}
                </h3>

                {createdListing.tagline && (
                  <p className="text-xs text-[#8A776D] line-clamp-1 mt-0.5">
                    {createdListing.tagline}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-4 text-xs">
                  <div>
                    <span className="text-[#8A776D]">Daily Rate:</span>{' '}
                    <strong className="text-[#E07A5F] text-sm">₹{createdListing.daily_price}/day</strong>
                  </div>
                  <div>
                    <span className="text-[#8A776D]">Deposit:</span>{' '}
                    <strong className="text-[#231C18]">₹{createdListing.security_deposit}</strong>
                  </div>
                  <div className="flex items-center gap-1 text-[#7E6C61]">
                    <MapPin className="h-3 w-3 text-[#E07A5F]" />
                    <span>{createdListing.area}, Gurugram</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Verification Timeline Notice */}
          <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-xs text-blue-900 leading-relaxed flex items-start gap-3">
            <Info className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <strong>What happens next?</strong> RentIt moderators inspect all equipment descriptions, authenticity, and photos within <strong>2–4 hours</strong>. You can check the real-time status of your gear anytime in your host dashboard.
            </div>
          </div>

          {/* Action CTAs */}
          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link
              href="/my-listings"
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[#E07A5F] px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] transition-all text-center cursor-pointer"
            >
              <Layers className="h-4 w-4" />
              View My Listings
            </Link>

            <button
              onClick={() => {
                setIsSubmitted(false);
                setCreatedListing(null);
                setTitle('');
                setTagline('');
                setDescription('');
                setDailyPrice('');
                setWeeklyPrice('');
                setMonthlyPrice('');
                setSecurityDeposit('');
                setImages([]);
                setHighlights([]);
                setBoxContents([]);
                setSpecs([]);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-6 py-3.5 text-sm font-semibold text-[#5C4D44] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              List Another Item
            </button>

            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-full border border-[#F4DDD0] bg-white px-5 py-3.5 text-sm font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors text-center"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: Main Listing Submission Form ──
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Page Title & Tagline Banner */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <Badge variant="peach">Host Onboarding • Gurugram</Badge>
          <span className="flex items-center gap-1 text-xs font-semibold text-[#7E6C61]">
            <MapPin className="h-3 w-3 text-[#E07A5F]" />
            Local Peer-to-Peer Hub
          </span>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#231C18] sm:text-4xl">
          List Your Item. <span className="text-[#E07A5F]">Earn Daily.</span>
        </h1>
        <p className="mt-2 text-sm sm:text-base text-[#7E6C61] max-w-2xl leading-relaxed">
          Share your cameras, creator gear, tech, and gaming consoles with trusted, ID-verified renters in Gurugram. 100% refundable security deposits protect your equipment.
        </p>
      </div>

      {/* Error Alert Banner */}
      {formError && (
        <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs sm:text-sm text-rose-800 flex items-start gap-3 animate-fade-in">
          <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <strong>Check the form:</strong> {formError}
          </div>
          <button
            onClick={() => setFormError(null)}
            className="text-rose-500 hover:text-rose-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Multi-Section Form Container */}
      <form onSubmit={handleSubmit} className="space-y-8">
        {/* SECTION A: Basic Information */}
        <section className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-3 pb-5 border-b border-[#F4DDD0]/60 mb-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
              <span className="font-bold text-sm">1</span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#231C18]">Basic Information</h2>
              <p className="text-xs text-[#8A776D]">Title, category, condition, and detailed description</p>
            </div>
          </div>

          <div className="space-y-5">
            {/* Title */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Listing Title <span className="text-[#E07A5F]">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Sony Alpha A7 IV Mirrorless Camera Body"
                maxLength={120}
                className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2.5 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                required
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-[#8A776D]">
                <span>Include brand, model, and key spec (min 5 characters)</span>
                <span>{title.length}/120</span>
              </div>
            </div>

            {/* Short Tagline */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Catchy Tagline <span className="text-[#8A776D] font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="e.g. Includes 2 high-capacity batteries & 128GB V90 card"
                maxLength={100}
                className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2.5 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
              />
            </div>

            {/* Category & Condition Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Category Dropdown */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                  Category <span className="text-[#E07A5F]">*</span>
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2.5 text-sm text-[#231C18] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 cursor-pointer"
                  required
                >
                  {loadingCategories ? (
                    <option value="">Loading categories...</option>
                  ) : (
                    categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))
                  )}
                </select>
                <p className="mt-1 text-[11px] text-[#8A776D]">Loaded from RentIt verified catalog</p>
              </div>

              {/* Condition Options */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                  Condition <span className="text-[#E07A5F]">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CONDITIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCondition(c)}
                      className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        condition === c
                          ? 'border-[#E07A5F] bg-[#FAF2EC] text-[#A44C34] shadow-2xs ring-1 ring-[#E07A5F]'
                          : 'border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC]/50'
                      }`}
                    >
                      <span>{c}</span>
                      <span className="text-[10px] text-[#8A776D] font-normal mt-0.5">
                        {c === 'Like New' ? 'Flawless' : c === 'Good' ? 'Minor wear' : 'Used'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Detailed Description */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Detailed Description <span className="text-[#E07A5F]">*</span>
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                placeholder="Describe your equipment's history, lens mounts, cosmetic state, recommended usage, and any handling instructions for the renter..."
                className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-3 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                required
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-[#8A776D]">
                <span>Help renters understand what makes your gear great (min 20 characters)</span>
                <span>{description.length} characters</span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION B: Item Images */}
        <section className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex items-center justify-between pb-5 border-b border-[#F4DDD0]/60 mb-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
                <span className="font-bold text-sm">2</span>
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#231C18]">Item Images</h2>
                <p className="text-xs text-[#8A776D]">Upload clear photos (at least 1 image, up to 5MB each)</p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#8A776D]">
              {images.length} {images.length === 1 ? 'image' : 'images'} added
            </span>
          </div>

          {/* Drag & Drop Area */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all cursor-pointer ${
              isDragging
                ? 'border-[#E07A5F] bg-[#FAF2EC]/80 ring-2 ring-[#E07A5F]/20'
                : 'border-[#F4DDD0] bg-[#FAF2EC]/30 hover:bg-[#FAF2EC]/60 hover:border-[#DEB8A0]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#E07A5F] shadow-xs mb-3">
              <Upload className="h-6 w-6" />
            </div>
            <p className="text-sm font-bold text-[#231C18]">
              Drag and drop your photos here, or <span className="text-[#E07A5F]">browse</span>
            </p>
            <p className="mt-1 text-xs text-[#8A776D]">
              JPEG, PNG, WebP, AVIF up to 5MB. Clear daylight photos get 3x more rental requests!
            </p>
          </div>

          {/* Uploaded Thumbnails Preview Grid */}
          {images.length > 0 && (
            <div className="mt-6">
              <p className="text-xs font-semibold text-[#5C4D44] mb-3">
                Select an image to set as the <strong>Cover Photo</strong> (marked with badge):
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {images.map((img) => (
                  <div
                    key={img.id}
                    className={`relative group rounded-xl overflow-hidden border transition-all ${
                      img.isPrimary
                        ? 'border-[#E07A5F] ring-2 ring-[#E07A5F] shadow-xs'
                        : 'border-[#F4DDD0] bg-white hover:border-[#DEB8A0]'
                    }`}
                  >
                    <div className="relative aspect-square w-full bg-[#FAF2EC]">
                      <Image
                        src={img.previewUrl}
                        alt="Listing upload preview"
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    </div>

                    {/* Primary Badge */}
                    {img.isPrimary && (
                      <div className="absolute top-2 left-2 z-10 flex items-center gap-1 rounded-md bg-[#E07A5F] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                        <Star className="h-3 w-3 fill-current" />
                        Cover Photo
                      </div>
                    )}

                    {/* Overlay Actions */}
                    <div className="absolute inset-0 bg-[#231C18]/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2 p-2">
                      {!img.isPrimary && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPrimaryImage(img.id);
                          }}
                          className="rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#231C18] hover:bg-[#FAF2EC] transition-colors cursor-pointer shadow-xs"
                        >
                          Set as Cover
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeImage(img.id);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700 transition-colors cursor-pointer shadow-xs"
                        title="Remove image"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* SECTION C: Pricing & Security Deposit */}
        <section className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-3 pb-5 border-b border-[#F4DDD0]/60 mb-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
              <span className="font-bold text-sm">3</span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#231C18]">Pricing & Security Deposit</h2>
              <p className="text-xs text-[#8A776D]">Set fair rates in Indian Rupees (₹)</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* Daily Price */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Daily Price (₹) <span className="text-[#E07A5F]">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8A776D]">
                  ₹
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={dailyPrice}
                  onChange={(e) => setDailyPrice(e.target.value)}
                  placeholder="e.g. 1500"
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white pl-8 pr-4 py-2.5 text-sm font-semibold text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                  required
                />
              </div>
              <p className="mt-1 text-[11px] text-[#8A776D]">Per 24 hours</p>
            </div>

            {/* Weekly Price */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Weekly Price (₹) <span className="text-[#8A776D] font-normal">(Optional)</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8A776D]">
                  ₹
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={weeklyPrice}
                  onChange={(e) => setWeeklyPrice(e.target.value)}
                  placeholder={suggestedWeekly ? `${suggestedWeekly}` : 'e.g. 8000'}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white pl-8 pr-4 py-2.5 text-sm font-semibold text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                />
              </div>
              <p className="mt-1 text-[11px] text-[#8A776D]">
                {suggestedWeekly ? `Suggested: ₹${suggestedWeekly} (7 days)` : '7-day rental rate'}
              </p>
            </div>

            {/* Monthly Price */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Monthly Price (₹) <span className="text-[#8A776D] font-normal">(Optional)</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8A776D]">
                  ₹
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={monthlyPrice}
                  onChange={(e) => setMonthlyPrice(e.target.value)}
                  placeholder={suggestedMonthly ? `${suggestedMonthly}` : 'e.g. 25000'}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white pl-8 pr-4 py-2.5 text-sm font-semibold text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                />
              </div>
              <p className="mt-1 text-[11px] text-[#8A776D]">
                {suggestedMonthly ? `Suggested: ₹${suggestedMonthly} (30 days)` : '30-day rental rate'}
              </p>
            </div>

            {/* Security Deposit */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Security Deposit (₹) <span className="text-[#E07A5F]">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8A776D]">
                  ₹
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={securityDeposit}
                  onChange={(e) => setSecurityDeposit(e.target.value)}
                  placeholder="e.g. 5000"
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white pl-8 pr-4 py-2.5 text-sm font-semibold text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                  required
                />
              </div>
              <p className="mt-1 text-[11px] text-[#8A776D]">100% Refundable</p>
            </div>
          </div>

          {/* TrustShield Security Deposit Note */}
          <div className="mt-6 rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC] p-4 flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-[#E07A5F] shrink-0 mt-0.5" />
            <div className="text-xs text-[#5C4D44] leading-relaxed">
              <strong className="text-[#231C18]">Refundable Security Deposit Protection:</strong> RentIt holds the security deposit securely in escrow during the rental period. It is 100% refundable to the renter upon return in original condition, subject to your inspection.
            </div>
          </div>
        </section>

        {/* SECTION D: Location in Gurugram */}
        <section className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-3 pb-5 border-b border-[#F4DDD0]/60 mb-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
              <span className="font-bold text-sm">4</span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#231C18]">Location in Gurugram</h2>
              <p className="text-xs text-[#8A776D]">Hyperlocal pickup and handover in Gurugram NCR</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {/* City */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                City
              </label>
              <input
                type="text"
                value="Gurugram (NCR)"
                disabled
                className="w-full rounded-xl border border-[#F4DDD0] bg-[#FAF2EC]/50 px-4 py-2.5 text-sm font-semibold text-[#5C4D44] cursor-not-allowed"
              />
              <p className="mt-1 text-[11px] text-[#8A776D]">RentIt initial launch city</p>
            </div>

            {/* Locality Dropdown */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Area / Locality <span className="text-[#E07A5F]">*</span>
              </label>
              <select
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2.5 text-sm text-[#231C18] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 cursor-pointer"
                required
              >
                {GURUGRAM_NEIGHBORHOODS.filter((n) => n !== 'All Gurugram').map((neighborhood) => (
                  <option key={neighborhood} value={neighborhood}>
                    {neighborhood}
                  </option>
                ))}
                <option value="Other">Other Gurugram Locality...</option>
              </select>
              <p className="mt-1 text-[11px] text-[#8A776D]">Select neighborhood</p>
            </div>

            {/* Postal Code */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                PIN Code <span className="text-[#8A776D] font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="e.g. 122002"
                maxLength={6}
                className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2.5 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
              />
              <p className="mt-1 text-[11px] text-[#8A776D]">6-digit postal code</p>
            </div>
          </div>

          {area === 'Other' && (
            <div className="mt-4">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Specify Your Gurugram Locality <span className="text-[#E07A5F]">*</span>
              </label>
              <input
                type="text"
                value={customArea}
                onChange={(e) => setCustomArea(e.target.value)}
                placeholder="e.g. Sector 57, Artemis Hospital Road"
                className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2.5 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                required
              />
            </div>
          )}
        </section>

        {/* SECTION E: Additional Details, Highlights & Box Contents */}
        <section className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-3 pb-5 border-b border-[#F4DDD0]/60 mb-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
              <span className="font-bold text-sm">5</span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#231C18]">Additional Details & Specifications</h2>
              <p className="text-xs text-[#8A776D]">Highlights, box contents, tech specs, and duration limits</p>
            </div>
          </div>

          <div className="space-y-6">
            {/* Highlights List */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Key Highlights / Features <span className="text-[#8A776D] font-normal">(Bullet Points)</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={highlightInput}
                  onChange={(e) => setHighlightInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addHighlight();
                    }
                  }}
                  placeholder="e.g. 4K 120fps video recording, In-body Image Stabilization"
                  className="flex-1 rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addHighlight}
                  className="rounded-xl bg-[#FAF2EC] border border-[#F4DDD0] px-4 py-2 text-xs font-bold text-[#A44C34] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
                >
                  Add Feature
                </button>
              </div>

              {highlights.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {highlights.map((h, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] py-1 pl-3 pr-2 text-xs font-medium text-[#231C18]"
                    >
                      <Sparkles className="h-3 w-3 text-[#E07A5F]" />
                      {h}
                      <button
                        type="button"
                        onClick={() => removeHighlight(i)}
                        className="rounded-full p-0.5 text-[#8A776D] hover:text-rose-600 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* What's In The Box */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                What&apos;s Included In The Box
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={boxInput}
                  onChange={(e) => setBoxInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addBoxItem();
                    }
                  }}
                  placeholder="e.g. 1x Camera Body, 2x Rechargeable Batteries, 1x Dual Charger, 1x Neck Strap"
                  className="flex-1 rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addBoxItem}
                  className="rounded-xl bg-[#FAF2EC] border border-[#F4DDD0] px-4 py-2 text-xs font-bold text-[#A44C34] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
                >
                  Add Item
                </button>
              </div>

              {boxContents.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {boxContents.map((item, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-white py-1 pl-3 pr-2 text-xs font-medium text-[#231C18]"
                    >
                      <PackageCheck className="h-3 w-3 text-[#E07A5F]" />
                      {item}
                      <button
                        type="button"
                        onClick={() => removeBoxItem(i)}
                        className="rounded-full p-0.5 text-[#8A776D] hover:text-rose-600 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Technical Specifications (Key-Value) */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                Technical Specifications <span className="text-[#8A776D] font-normal">(e.g. Brand, Mount, Weight)</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={specKey}
                  onChange={(e) => setSpecKey(e.target.value)}
                  placeholder="Property (e.g. Sensor)"
                  className="sm:col-span-2 rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none"
                />
                <input
                  type="text"
                  value={specVal}
                  onChange={(e) => setSpecVal(e.target.value)}
                  placeholder="Value (e.g. 33MP Full-Frame)"
                  className="sm:col-span-2 rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-sm text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addSpec}
                  className="rounded-xl bg-[#FAF2EC] border border-[#F4DDD0] px-4 py-2 text-xs font-bold text-[#A44C34] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
                >
                  Add Spec
                </button>
              </div>

              {specs.length > 0 && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {specs.map((s, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-xl border border-[#F4DDD0] bg-[#FAF2EC]/50 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#5C4D44]">{s.key}:</span>{' '}
                        <span className="text-[#231C18]">{s.value}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSpec(i)}
                        className="text-[#8A776D] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rental Duration Limits & Cancellation Policy */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-4 border-t border-[#F4DDD0]/60">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                  Min Rental Days
                </label>
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={minDays}
                  onChange={(e) => setMinDays(e.target.value)}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-sm text-[#231C18] focus:border-[#E07A5F] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#8A776D]">Default: 1 day</p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                  Max Rental Days
                </label>
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={maxDays}
                  onChange={(e) => setMaxDays(e.target.value)}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-sm text-[#231C18] focus:border-[#E07A5F] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#8A776D]">Default: 30 days</p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5C4D44] mb-1.5">
                  Cancellation Policy
                </label>
                <select
                  value={cancellationPolicy}
                  onChange={(e) => setCancellationPolicy(e.target.value)}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white px-4 py-2 text-xs font-medium text-[#231C18] focus:border-[#E07A5F] focus:outline-none cursor-pointer"
                >
                  <option value="Free cancellation up to 24 hours before pickup">
                    Free cancel up to 24h before
                  </option>
                  <option value="Flexible: Free cancellation up to 12 hours before pickup">
                    Flexible: up to 12h before
                  </option>
                </select>
                <p className="mt-1 text-[11px] text-[#8A776D]">Renter cancellation term</p>
              </div>
            </div>
          </div>
        </section>

        {/* Form Submission Actions & Review Notice */}
        <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="text-center sm:text-left">
            <p className="text-xs font-bold uppercase tracking-wider text-[#E07A5F] mb-1">
              Quality & Trust Assurance
            </p>
            <p className="text-xs text-[#7E6C61] max-w-md">
              Submissions are automatically routed to our Gurugram verification queue with status <strong className="text-[#231C18]">&quot;pending&quot;</strong>. Once approved, your item goes live on the marketplace.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#E07A5F] px-8 py-4 text-sm font-bold text-white shadow-md shadow-[#E07A5F]/20 hover:bg-[#CC684E] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{submitProgress || 'Submitting listing...'}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Submit Listing for Review</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function ListItemPage() {
  return (
    <div className="min-h-screen bg-[#FDF9F6] pb-24 pt-4">
      <Suspense
        fallback={
          <div className="min-h-[70vh] flex flex-col items-center justify-center py-20 px-4">
            <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
            <p className="text-sm font-semibold text-[#5C4D44]">Loading listing studio...</p>
          </div>
        }
      >
        <ListItemContent />
      </Suspense>
    </div>
  );
}
