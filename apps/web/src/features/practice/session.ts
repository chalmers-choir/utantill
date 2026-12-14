import { voice } from "../../shared/audio/capture";
import { Practice } from "./engine";

const singer = (localStorage.utantillId ??= crypto.randomUUID());
export const url = "/api/practice/" + singer;
let saving = Promise.resolve();
export const practice = new Practice((data, clip) => {
  saving = saving
    .then(async () => {
      const response = await fetch(url, {
        method: "POST",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw Error();
      const { id } = await response.json();
      if (clip) {
        try {
          await voice(id, "save", clip);
        } catch {
          practice.error =
            "Score saved, but the recording could not be stored. Check browser storage space.";
        }
      }
    })
    .catch(() => {
      practice.error = "Could not save this session. Check your connection.";
    });
});
practice.offset = Number(localStorage.utantillDelay ?? 100);
export const waitForSave = () => saving;
