import { Suspense } from "react";
import TrackView from "./TrackView";

// The incident id comes in as ?id=…, so this page is static and also ships inside the app.
export default function TrackPage() {
  return (
    <Suspense fallback={null}>
      <TrackView />
    </Suspense>
  );
}
