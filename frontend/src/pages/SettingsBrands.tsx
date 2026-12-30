// Settings → Brands (admin): the brand list used on every page; add and remove brands.
import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { RemoveBrand } from "@/components/RemoveBrand";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, ErrorState, Input, Loading } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, type BrandRow } from "@/lib/api";
import { done, failed } from "@/lib/notify";
import { useBrandList } from "@/lib/queries";
import { fmtNum } from "@/lib/utils";

export function Brands() {
  const qc = useQueryClient();
  const list = useBrandList();
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [removing, setRemoving] = React.useState<BrandRow | null>(null);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.saveBrand(name.trim());
      const had = list.data?.some((b) => b.name === r.name);
      done(had ? "Nothing to add" : "Brand added", had ? `${r.name} is already in the list` : r.name);
      setName("");
      await Promise.all(["brands", "brand-list"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    } catch (err) { failed(err); }
    finally { setBusy(false); }
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Brands" description="The brands offered in Product import, Add product and the Inventory filter." />
      <form onSubmit={add} className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="New brand name" placeholder="New brand name" className="w-64" />
        <Button type="submit" disabled={!name.trim() || busy}><Plus />Add brand</Button>
      </form>
      {list.isPending ? <Loading /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : (
        <Table stack>
          <THead><tr><TH>Brand</TH><TH align="right" className="w-32">Products</TH><TH className="w-40" /></tr></THead>
          <TBody>
            {list.data.map((b) => (
              <TR key={b.name}>
                <TD cell="title" className="font-medium">{b.name}</TD>
                <TD align="right" label="Products" className="tabular">
                  {b.products ? <Link className="text-blue-700 hover:underline" to={`/inventory?brand=${encodeURIComponent(b.name)}`}>{fmtNum(b.products)}</Link> : 0}
                </TD>
                <TD align="right" cell="plain">
                  <Button variant="ghost" size="sm" onClick={() => setRemoving(b)}><Trash2 />Remove</Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <div className="border-t border-slate-200 px-4 py-3 text-[12.5px] text-slate-500">
        Any brand can be removed once it has no products. To remove a brand that has products, first delete them in Inventory (choose the brand, then Delete all), then remove it here.
      </div>
      <RemoveBrand name={removing?.name ?? ""} products={removing?.products} onClose={() => setRemoving(null)} />
    </Card>
  );
}
