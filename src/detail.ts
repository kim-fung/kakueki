/** Whether this is a phone. These have little memory, and a small screen that hides fine detail. */
const phone = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;

/** How much work the game puts into the picture, besides what the graphics settings say. */
export const detail = {
  phone,
  /** How large pictures on surfaces are, compared to how they were painted. */
  pictures: phone ? 0.5 : 1,
  /** On the lowest setting, light is worked out roughly and shapes are simple much closer by. */
  simple: false,
};
