import os
import random
from PIL import Image

# Disable the decompression bomb limit
Image.MAX_IMAGE_PIXELS = None

# Dictionary mapping short resolution names to (width, height)
RESOLUTIONS = {
    "fhd": (1920, 1080),
    "2k": (2560, 1440),
    "4k": (3840, 2160),
}

source_folder = "source_images"
output_folder = "output_images"
resolutions = ["fhd", "2k", "4k"]
num_files = 100
margin_x = 2000  # Exclude left < 2000 and left > img_width - 2000
margin_y = 6000  # Exclude top < 6000 and top > img_height - 6000

# Blackout filtering settings (catches unmapped/spliced mosaic borders)
BLACK_PIXEL_THRESHOLD = 2      # Grayscale value <= 2 counts as pure black padding
MAX_BLACK_RATIO = 0.005        # Reject if > 0.5% of the crop is blacked out
MAX_ATTEMPTS_PER_FILE = 50     # Safety cap to prevent infinite loops

IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp")


def has_blackout_area(crop_img, black_threshold=2, max_black_ratio=0.005):
    """Returns True if the crop contains spliced/unmapped pure-black regions."""
    # Downscale to a small thumbnail first for near-instant evaluation
    thumb = crop_img.resize((320, 180), Image.Resampling.BILINEAR).convert("L")
    hist = thumb.histogram()
    black_pixels = sum(hist[: black_threshold + 1])
    total_pixels = thumb.width * thumb.height
    return (black_pixels / total_pixels) > max_black_ratio


def save_resized_subimage(base_crop, width, height, output_filename):
    """Saves the base crop directly if dimensions match, or downscales it smoothly."""
    if base_crop.size == (width, height):
        out_img = base_crop
    else:
        out_img = base_crop.resize((width, height), Image.Resampling.LANCZOS)

    out_img.save(output_filename, quality=95)
    return output_filename


def save_random_subimages(
    filename,
    resolutions=None,
    num_files=5,
    margin_x=0,
    margin_y=0,
    output_folder=None,
    output_prefix=None,
):
    """Opens the image once, crops valid (non-blackout) regions, and scales down to lower resolutions."""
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

        # Find the largest resolution in the list to serve as the master crop
        max_req_width, max_req_height = max(
            (dims for _, dims, _ in validated_resolutions), key=lambda d: d[0] * d[1]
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

            # Save the master crop and downscale copies into their respective resolution subfolders
            for res_key, (width, height), res_folder in validated_resolutions:
                out_filename = f"{name}_{res_key}_{rand_left:x}_{rand_top:x}{ext}"
                out_path = os.path.join(res_folder, out_filename)

                saved = save_resized_subimage(master_crop, width, height, out_path)
                saved_files.append(saved)
                print("Saved file:", saved)

    return saved_files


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
    )
    all_saved_files.extend(files)

print(f"\nTotal saved files across all images: {len(all_saved_files)}")
