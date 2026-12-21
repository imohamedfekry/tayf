import { ArticleCard } from "./components/ArticleCard";
import { Button } from "./components/Button";
import { Callout } from "./components/Callout";
import { Gallery } from "./components/Gallery";
import { InviteForm } from "./components/InviteForm";
import { KpiTile } from "./components/KpiTile";
import { Notice } from "./components/Notice";
import { PlanPicker } from "./components/PlanPicker";
import { PricingCard } from "./components/PricingCard";
import { ProductCard } from "./components/ProductCard";
import { ProfileCard } from "./components/ProfileCard";
import { SearchBar } from "./components/SearchBar";
import { SplitButton } from "./components/SplitButton";
import { Tabs } from "./components/Tabs";
import { Toolbar } from "./components/Toolbar";

export function App() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Acme</h1>
        <SearchBar />
        <div className="flex items-center gap-2">
          <Button data-check="cta-button" className="bg-zinc-900 text-white hover:bg-zinc-800">
            New project
          </Button>
          <SplitButton label="Publish" menuLabel="More publish options" check="split-ltr" />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-4">
        <Tabs />
        <Toolbar />
      </div>

      <Notice />

      <div className="grid gap-6 md:grid-cols-3">
        <ProductCard />
        <KpiTile />
        <ProfileCard />
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <PricingCard />
        <ArticleCard />
        <PlanPicker />
      </div>

      <Callout />

      <div className="grid gap-6 md:grid-cols-2">
        <Gallery />
        <InviteForm />
      </div>

      <section dir="rtl" lang="ar" className="space-y-3">
        <h2 className="font-semibold">معاينة الواجهة العربية</h2>
        <SplitButton label="نشر" menuLabel="خيارات النشر" check="split-rtl" />
      </section>
    </div>
  );
}
