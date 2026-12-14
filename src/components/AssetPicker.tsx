import "./AssetPicker.css";

import { CSSProperties, useCallback, useMemo } from "react";
import OBR, { ImageAssetType, ImageDownload } from "@owlbear-rodeo/sdk";
import { SimplifiedItem } from "../types/misc";

export interface AssetPickerProps {
    value: SimplifiedItem[];
    setValue: (value: ImageDownload[]) => void;
    multiple?: boolean;
    defaultSearch?: string;
    typeHint?: ImageAssetType;
    style?: CSSProperties;
}

export default function AssetPicker(props: AssetPickerProps) {
    const handlePickAsset = useCallback(() => {
        OBR.assets.downloadImages(props.multiple, props.defaultSearch, props.typeHint).then(assets => {
            props.setValue(assets);
        });
    }, [props]);

    const title = useMemo(() => {
        if (props.value.length === 0) {
            return "Select asset";
        }
        return `Select asset (${props.value.map(asset => asset.name).join(", ")})`;
    }, [props.value]);

    return (
        <button
            type="button"
            style={props.style}
            onClick={handlePickAsset}
            title={title}
            className="px-2.5 py-1 rounded-lg border border-panel-active/60 text-xs font-bold text-[#bb99ff] hover:bg-panel-active/15 transition-colors outline-none max-w-full"
        >
            <span className="inline-block max-w-full overflow-hidden text-ellipsis whitespace-nowrap align-middle">
                {title}
            </span>
        </button>
    );
}
