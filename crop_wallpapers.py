import json
import os
import random
import shutil
from PIL import Image

# Disable the decompression bomb limit
Image.MAX_IMAGE_PIXELS = None

# Dictionary mapping short resolution names to (width, height)
RESOLUTIONS = {
    "fhd": (1920, 1080),
    "2k": (2560, 1440),
    "4k": (3840, 2160),
}

# Lightbox view image parameters
VIEW_FOLDER_NAME = "view"
VIEW_WIDTH = 1440
VIEW_HEIGHT = 810
VIEW_QUALITY = 60

# Thumbnail preview image parameters
PREVIEW_FOLDER_NAME = "preview"
PREVIEW_MAX_SIZE = 383
PREVIEW_QUALITY = 85

source_folder = "source_images"
output_folder = "output_images"
archive_folder = "output_images_old"
resolutions = ["fhd", "2k", "4k"]
num_files = 100
margin_x = 2000  # Exclude left < 2000 and left > img_width - 2000
margin_y = 6000  # Exclude top < 6000 and top > img_height - 6000

# Blackout filtering settings (catches unmapped/spliced mosaic borders)
BLACK_PIXEL_THRESHOLD = 2      # Grayscale value <= 2 counts as pure black padding
MAX_BLACK_RATIO = 0.005        # Reject if > 0.5% of the crop is blacked out
MAX_ATTEMPTS_PER_FILE = 50     # Safety cap to prevent infinite loops

IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp")


def archive_previous_output(src_dir, dst_dir):
    """Moves all existing files from src_dir into matching subfolders inside dst_dir."""
    if not os.path.isdir(src_dir):
        return

    moved_count = 0

    for root, dirs, files in os.walk(src_dir, topdown=False):
        rel_path = os.path.relpath(root, src_dir)
        target_dir = dst_dir if rel_path == "." else os.path.join(dst_dir, rel_path)

        if files:
            os.makedirs(target_dir, exist_ok=True)
            for file in files:
                src_file = os.path.join(root, file)
                dst_file = os.path.join(target_dir, file)
                shutil.move(src_file, dst_file)
                moved_count += 1

        # Remove emptied subdirectories inside output_images (keep output_images itself)
        if root != src_dir and not os.listdir(root):
            os.rmdir(root)

    if moved_count > 0:
        print(f"Moved {moved_count} existing files from '{src_dir}' to '{dst_dir}'")


def has_blackout_area(crop_img, black_threshold=2, max_black_ratio=0.005):
    """Returns True if the crop contains spliced/unmapped pure-black regions."""
    thumb = crop_img.resize((320, 180), Image.Resampling.BILINEAR).convert("L")
    hist = thumb.histogram()
    black_pixels = sum(hist[: black_threshold + 1])
    total_pixels = thumb.width * thumb.height
    return (black_pixels / total_pixels) > max_black_ratio


def _get_save_kwargs(output_filename, quality):
    """Returns format-specific save options with optimize and progressive JPEG enabled."""
    ext = os.path.splitext(output_filename)[1].lower()
    if ext in (".jpg", ".jpeg"):
        return {"quality": quality, "optimize": True, "progressive": True}
    if ext == ".png":
        return {"optimize": True}
    return {"quality": quality}


def save_resized_subimage(base_crop, width, height, output_filename, quality=95):
    """Saves the base crop directly if dimensions match, or downscales it smoothly."""
    if base_crop.size == (width, height):
        out_img = base_crop
    else:
        out_img = base_crop.resize((width, height), Image.Resampling.LANCZOS)

    out_img.save(output_filename, **_get_save_kwargs(output_filename, quality))
    return output_filename


def save_preview_subimage(base_crop, max_side, output_filename, quality=85):
    """Saves a proportionally scaled preview with its largest side <= max_side."""
    preview_img = base_crop.copy()
    preview_img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    preview_img.save(output_filename, **_get_save_kwargs(output_filename, quality))
    return output_filename


def save_random_subimages(
    filename,
    resolutions=None,
    num_files=5,
    margin_x=0,
    margin_y=0,
    output_folder=None,
    output_prefix=None,
    view_folder_name=VIEW_FOLDER_NAME,
    view_width=VIEW_WIDTH,
    view_height=VIEW_HEIGHT,
    view_quality=VIEW_QUALITY,
    preview_folder_name=PREVIEW_FOLDER_NAME,
    preview_max_size=PREVIEW_MAX_SIZE,
    preview_quality=PREVIEW_QUALITY,
):
    """Opens the image once, crops valid (non-blackout) regions, and saves all resolutions, view, and preview."""
    if resolutions is None:
        resolutions = ["4k"]
    elif isinstance(resolutions, str):
        resolutions = [resolutions]

    # Validate all requested resolutions and create their subfolders upfront
    validated_resolutions = []
    for res in resolutions:
        res_key = res.lower()
        if res_key not in RESOLUTIONS:
            valid_options = ", ".join(RESOLUTIONS.keys())
            raise ValueError(
                f"Unknown resolution '{res}'. Choose from: {valid_options}"
            )
        res_folder = os.path.join(output_folder, res_key) if output_folder else res_key
        os.makedirs(res_folder, exist_ok=True)
        validated_resolutions.append((res_key, RESOLUTIONS[res_key], res_folder))

    # Create the 'view' folder next to 'preview', 'fhd', '2k', '4k'
    view_folder = None
    if view_folder_name and view_width and view_height:
        view_folder = (
            os.path.join(output_folder, view_folder_name)
            if output_folder
            else view_folder_name
        )
        os.makedirs(view_folder, exist_ok=True)

    # Create the 'preview' folder
    preview_folder = None
    if preview_folder_name and preview_max_size:
        preview_folder = (
            os.path.join(output_folder, preview_folder_name)
            if output_folder
            else preview_folder_name
        )
        os.makedirs(preview_folder, exist_ok=True)

    base_target = output_prefix if output_prefix else filename
    base_name = os.path.basename(base_target)
    name, ext = os.path.splitext(base_name)

    # Replace spaces with underscores in the output filename
    name = name.replace(" ", "_")

    # Shorten .jpeg extension to .jpg
    if ext.lower() == ".jpeg":
        ext = ".jpg"

    saved_files = []

    with Image.open(filename) as img:
        img_width, img_height = img.size

        # Find the largest dimensions across requested resolutions and view size
        all_target_dims = [dims for _, dims, _ in validated_resolutions]
        if view_folder:
            all_target_dims.append((view_width, view_height))

        max_req_width, max_req_height = max(
            all_target_dims, key=lambda d: d[0] * d[1]
        )

        min_left = margin_x
        max_left = min(img_width - max_req_width, img_width - margin_x)

        min_top = margin_y
        max_top = min(img_height - max_req_height, img_height - margin_y)

        if min_left > max_left or min_top > max_top:
            raise ValueError(
                f"Margins ({margin_x}, {margin_y}) and max crop size ({max_req_width}x{max_req_height}) "
                f"leave no valid area in source image ({img_width}x{img_height})."
            )

        for i in range(num_files):
            master_crop = None
            rand_left = 0
            rand_top = 0

            # Retry random coordinates until a clean crop without spliced blackout areas is found
            for attempt in range(MAX_ATTEMPTS_PER_FILE):
                cand_left = random.randint(min_left, max_left)
                cand_top = random.randint(min_top, max_top)

                master_box = (
                    cand_left,
                    cand_top,
                    cand_left + max_req_width,
                    cand_top + max_req_height,
                )
                candidate_crop = img.crop(master_box)

                if not has_blackout_area(
                    candidate_crop, BLACK_PIXEL_THRESHOLD, MAX_BLACK_RATIO
                ):
                    master_crop = candidate_crop
                    rand_left = cand_left
                    rand_top = cand_top
                    break

            if master_crop is None:
                print(
                    f"Warning: Could not find a blackout-free crop after "
                    f"{MAX_ATTEMPTS_PER_FILE} attempts (file {i + 1}/{num_files}). Skipping."
                )
                continue

            # Save the thumbnail preview image
            if preview_folder:
                preview_filename = f"{name}_{preview_folder_name}_{rand_left:x}_{rand_top:x}{ext}"
                preview_path = os.path.join(preview_folder, preview_filename)
                saved_preview = save_preview_subimage(
                    master_crop, preview_max_size, preview_path, quality=preview_quality
                )
                saved_files.append(saved_preview)
                print("Saved file:", saved_preview)

            # Save the lightweight lightbox view image
            if view_folder:
                view_filename = f"{name}_{view_folder_name}_{rand_left:x}_{rand_top:x}{ext}"
                view_path = os.path.join(view_folder, view_filename)
                saved_view = save_resized_subimage(
                    master_crop, view_width, view_height, view_path, quality=view_quality
                )
                saved_files.append(saved_view)
                print("Saved file:", saved_view)

            # Save the master crop and downscale copies into their respective resolution subfolders
            for res_key, (width, height), res_folder in validated_resolutions:
                out_filename = f"{name}_{res_key}_{rand_left:x}_{rand_top:x}{ext}"
                out_path = os.path.join(res_folder, out_filename)

                saved = save_resized_subimage(master_crop, width, height, out_path)
                saved_files.append(saved)
                print("Saved file:", saved)

    return saved_files


if __name__ == "__main__":
    # Move any existing content from output_images to output_images_old before generating new files
    archive_previous_output(output_folder, archive_folder)

    # Process all image files in source_images
    all_saved_files = []

    for entry in sorted(os.listdir(source_folder)):
        source_path = os.path.join(source_folder, entry)

        if not os.path.isfile(source_path) or not entry.lower().endswith(IMAGE_EXTENSIONS):
            continue

        name, _ = os.path.splitext(entry)
        image_folder = name.lower().replace(" ", "_")
        target_folder = os.path.join(output_folder, image_folder) if output_folder else image_folder

        print(f"\nProcessing: {source_path} -> folder '{target_folder}'")
        files = save_random_subimages(
            filename=source_path,
            resolutions=resolutions,
            num_files=num_files,
            margin_x=margin_x,
            margin_y=margin_y,
            output_folder=target_folder,
            view_folder_name=VIEW_FOLDER_NAME,
            view_width=VIEW_WIDTH,
            view_height=VIEW_HEIGHT,
            view_quality=VIEW_QUALITY,
            preview_folder_name=PREVIEW_FOLDER_NAME,
            preview_max_size=PREVIEW_MAX_SIZE,
            preview_quality=PREVIEW_QUALITY,
        )
        all_saved_files.extend(files)

    print(f"\nTotal saved files across all images: {len(all_saved_files)}")

    # Build gallery manifest
    manifest = {}
    if os.path.isdir(output_folder):
        for image_dir in sorted(os.listdir(output_folder)):
            image_dir_path = os.path.join(output_folder, image_dir)
            if not os.path.isdir(image_dir_path):
                continue

            manifest[image_dir] = {}
            for res_dir in sorted(os.listdir(image_dir_path)):
                res_dir_path = os.path.join(image_dir_path, res_dir)
                if not os.path.isdir(res_dir_path):
                    continue

                files = sorted(
                    f for f in os.listdir(res_dir_path)
                    if f.lower().endswith(IMAGE_EXTENSIONS)
                )
                if files:
                    manifest[image_dir][res_dir] = files

    manifest_path = os.path.join(output_folder, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Gallery manifest saved to: {manifest_path}")
