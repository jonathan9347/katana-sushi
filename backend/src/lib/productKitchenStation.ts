import { z } from "zod";

export const kitchenStationSchema = z.enum(["hot", "roll"]);

export type KitchenStation = z.infer<typeof kitchenStationSchema>;
