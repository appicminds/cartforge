import { z } from "zod";
import { BASE_COLORS, HEX_COLOR } from "@cartforge/types";

const name = z.string().trim().min(1, "Give the color a name").max(80);
const hex = z
  .string()
  .trim()
  .regex(HEX_COLOR, "Use a color like #1f4fd6")
  .transform((s) => s.toLowerCase());
const baseColors = z
  .array(z.enum(BASE_COLORS))
  .max(5, "Choose up to 5 base colors")
  .transform((a) => [...new Set(a)]);

/** A colour in the store's library. Base colours are guessed from the name when left out. */
export const storeColorSchema = z.object({ name, hex, base_colors: baseColors.optional() });
export type StoreColorInput = z.infer<typeof storeColorSchema>;

/** Renaming or recolouring changes the colour on every product that uses it. */
export const storeColorUpdateSchema = z
  .object({ name: name.optional(), hex: hex.optional(), base_colors: baseColors.optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to change");
export type StoreColorUpdateInput = z.infer<typeof storeColorUpdateSchema>;
