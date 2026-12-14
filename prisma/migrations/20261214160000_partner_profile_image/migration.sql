-- Partner profile photo (Cloudinary URL)
ALTER TABLE "partners"
  ADD COLUMN IF NOT EXISTS "profile_image" TEXT;
