"use client";
import { useEffect, useId, useState } from "react";
import { IMAGE_TYPES, loadNaming, rememberProduct, saveNaming, type Naming } from "@/lib/fileName";
import { Input, Select } from "../ui";

/**
 * Product name + image type, shared by every Image studio download so files follow
 * one convention (product-type-size.ext). Remembered in this browser.
 */
export function useNaming() {
  const [naming, setNamingState] = useState<Naming>({ product: "", type: IMAGE_TYPES[0] });
  const [products, setProducts] = useState<string[]>([]);
  useEffect(() => {
    const saved = loadNaming();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore saved naming once on mount
    setNamingState(saved.naming);
    setProducts(saved.products);
  }, []);
  const setNaming = (p: Partial<Naming>) =>
    setNamingState((cur) => {
      const next = { ...cur, ...p };
      saveNaming(next);
      return next;
    });
  /** Call when a file is downloaded, so its product shows up in the suggestions. */
  const remember = () => setProducts((list) => rememberProduct(list, naming.product));
  return { naming, setNaming, products, remember };
}

export function FileNameFields({
  naming,
  setNaming,
  products,
  example,
}: {
  naming: Naming;
  setNaming: (p: Partial<Naming>) => void;
  products: string[];
  /** The file name the current settings give, shown under the fields. */
  example: string;
}) {
  const id = useId();
  const isOther = !(IMAGE_TYPES as readonly string[]).includes(naming.type);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Product name</span>
          <Input value={naming.product} onChange={(e) => setNaming({ product: e.target.value.slice(0, 60) })} placeholder="e.g. Virtuoso" list={`${id}-products`} />
          <datalist id={`${id}-products`}>
            {products.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Image type</span>
          <Select value={isOther ? "__other" : naming.type} onChange={(e) => setNaming({ type: e.target.value === "__other" ? "" : e.target.value })}>
            {IMAGE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            <option value="__other">Other…</option>
          </Select>
        </label>
      </div>
      {isOther && <Input value={naming.type} onChange={(e) => setNaming({ type: e.target.value.slice(0, 40) })} placeholder="Type your own image type" aria-label="Image type" />}
      <p className="break-all text-xs text-slate-500">
        File name: <span className="font-medium text-slate-800">{example}</span>
      </p>
    </div>
  );
}
