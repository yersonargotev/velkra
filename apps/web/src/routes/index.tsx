import { createFileRoute } from "@tanstack/react-router";

import { Button } from "@velkra/ui/components/button";

export const Route = createFileRoute("/")({
  component: HomeComponent,
});

function HomeComponent() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">Inicio</h1>
      <p className="text-muted-foreground">
        Velkra está en construcción. Esta pantalla funciona sin conexión.
      </p>
      <Button size="lg" disabled>
        Nueva venta
      </Button>
    </main>
  );
}
