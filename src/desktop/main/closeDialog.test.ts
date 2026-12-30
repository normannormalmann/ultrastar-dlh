import { expect, test } from "bun:test";
import { closeDialogOptions } from "./closeDialog.ts";

test("the close dialog speaks the configured language", () => {
  expect(closeDialogOptions("de", "en-US")).toMatchObject({
    message: "Ungespeicherte Noten verwerfen?",
    buttons: ["Weiter bearbeiten", "Verwerfen und schließen"],
  });
  expect(closeDialogOptions("en", "de-DE")).toMatchObject({
    message: "Discard unsaved notes?",
    buttons: ["Keep editing", "Discard and close"],
  });
  expect(closeDialogOptions("es", "de-DE")).toMatchObject({
    message: "¿Descartar las notas sin guardar?",
    buttons: ["Seguir editando", "Descartar y cerrar"],
  });
});

test("without a setting the system language counts, else German", () => {
  expect(closeDialogOptions(undefined, "es-MX").buttons[0]).toBe("Seguir editando");
  expect(closeDialogOptions(undefined, "fr-FR").buttons[0]).toBe("Weiter bearbeiten");
  expect(closeDialogOptions("xx", "en-GB").buttons[0]).toBe("Keep editing");
});
