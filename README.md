# High-Resolution Image Wallpaper Cropper

A Python utility designed to extract random, high-resolution wallpaper crops from ultra-high-resolution (multi-gigapixel) astronomical and mosaic images. It automatically filters out unmapped blacked-out mosaic borders and generates identically framed copies across multiple display resolutions (`fhd`, `2k`, `4k`).

## Features

- **Multi-Gigapixel Support:** Bypasses Pillow's decompression bomb limit (`Image.MAX_IMAGE_PIXELS = None`) and decodes each massive source image only once per batch.
- **Identical Multi-Resolution Framing:** Crops the highest requested resolution once per iteration and smoothly downscales it using Lanczos resampling (`Image.Resampling.LANCZOS`) so all resolution variants frame the exact same region.
- **Spliced Blackout Filtering:** Analyzes a downscaled grayscale histogram of every candidate crop to reject images containing unmapped pure-black mosaic borders or splicing artifacts.
- **Configurable Safe Margins:** Excludes outer edges (`margin_x`, `margin_y`) from the random sampling range.
- **Organized Output Structure:** Automatically creates lowercase, underscore-separated folders per source image, subdivided by resolution (`fhd/`, `2k/`, `4k/`), and encodes the exact top-left crop coordinates in hexadecimal in the filename.

## Requirements

- Python 3.7+
- [Pillow](https://python-pillow.org) (`PIL`)

Install the dependency via `pip`:

```bash
pip install pillow
```

> **Note:** Processing multi-gigapixel images (e.g., 3+ gigapixels) requires substantial system RAM (typically 10 GB+ free memory) while the source image is open.

## Project Structure

```text
project_root/
├── crop_wallpapers.py       # Main script
├── source_images/           # Place your input images here (.jpg, .jpeg, .png, .tif, .tiff, .webp)
│   ├── Orion Nebula.jpeg
│   └── Galactic Center.jpeg
└── output_images/           # Generated automatically when the script runs
    ├── orion_nebula/
    │   ├── fhd/
    │   │   └── Orion_Nebula_fhd_7d0_1770.jpg
    │   ├── 2k/
    │   │   └── Orion_Nebula_2k_7d0_1770.jpg
    │   └── 4k/
    │       └── Orion_Nebula_4k_7d0_1770.jpg
    └── galactic_center/
        └── ...
```

## Configuration

Edit the settings at the top of the script to customize your batch run:

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `source_folder` | `"source_images"` | Directory containing input images to process. |
| `output_folder` | `"output_images"` | Root directory where all generated subfolders and crops are saved. |
| `resolutions` | `["fhd", "2k", "4k"]` | List of resolution presets to generate (`fhd`: 1920x1080, `2k`: 2560x1440, `4k`: 3840x2160). |
| `num_files` | `100` | Number of random crop sets to generate per source image. |
| `margin_x` | `2000` | Minimum horizontal distance (in pixels) from the left and right edges of the source image. |
| `margin_y` | `6000` | Minimum vertical distance (in pixels) from the top and bottom edges of the source image. |
| `BLACK_PIXEL_THRESHOLD` | `2` | Grayscale intensity (`0–255`) at or below which a pixel is considered blacked out. |
| `MAX_BLACK_RATIO` | `0.005` | Maximum allowed fraction (`0.5%`) of black pixels before a crop is rejected. |
| `MAX_ATTEMPTS_PER_FILE` | `50` | Maximum retries to find a clean crop per iteration before skipping. |

## Usage

1. Create a `source_images` folder in the same directory as the script and place your high-resolution images inside it.
2. Adjust `num_files`, `margin_x`, `margin_y`, or `resolutions` at the top of the script if needed.
3. Run the script:

```bash
python crop_wallpapers.py
```

### Filename Convention

Saved files follow the pattern `<Image_Name>_<res>_<left_hex>_<top_hex>.jpg`:

- **`Image_Name`:** Original filename with spaces replaced by underscores.
- **`res`:** Resolution key (`fhd`, `2k`, or `4k`).
- **`left_hex` / `top_hex`:** Top-left `(x, y)` pixel coordinates of the crop in lowercase hexadecimal (without leading zeros), allowing you to locate the exact spot in the source image or match identical crops across resolution folders.

### Minify JS
```bash
npm install -g google-closure-compiler
npx google-closure-compiler --js=www/index.js --js_output_file=www/index-min.js
```
