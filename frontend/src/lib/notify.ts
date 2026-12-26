import { toast } from "sonner";

/** The pop-up after every finished action: what was done ("Product added"), then
 *  the details. Pass an id for actions that can follow each other quickly, so the
 *  newest replaces the one before instead of piling up. */
export function done(title: string, details?: string, id?: string) {
  toast.dismiss("error");   // tried again and it worked: the earlier problem is over
  toast.success(title, { description: details, duration: 5000, id });
}

/** The red pop-up when an action failed. It stays longer, so it can be read. */
export const failed = (error: unknown, title = "That didn't work") =>
  toast.error(title, { description: error instanceof Error ? error.message : String(error), duration: 10000, id: "error" });
