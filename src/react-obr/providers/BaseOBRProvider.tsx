/* eslint-disable react-refresh/only-export-components */

import OBR, { Metadata, Permission, Player } from "@owlbear-rodeo/sdk";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { log_error } from "../../logging";

export interface BaseOBRContextType {
    party: Player[];
    player: Player | null;
    roomMetadata: Metadata;
    sceneMetadata: Metadata;
    setRoomMetadata: (metadata: Partial<Metadata>) => void;
    setSceneMetadata: (metadata: Partial<Metadata>) => void;
    setPlayerMetadata: (metadata: Partial<Metadata>) => void;
    roomPermissions: Permission[];
    ready: boolean;
    sceneReady: boolean;
}

const BaseOBRContext = createContext<BaseOBRContextType>({
    party: [],
    player: null,
    roomMetadata: {},
    sceneMetadata: {},
    setRoomMetadata: () => {},
    setSceneMetadata: () => {},
    setPlayerMetadata: () => {},
    roomPermissions: [],
    ready: false,
    sceneReady: false
});
export const useOBR = () => useContext(BaseOBRContext);

export function BaseOBRProvider({ children }: { children: React.ReactNode }) {
    const [party, setParty] = useState<Player[]>([]);
    const [player, setPlayer] = useState<Player | null>(null);
    const [roomMetadata, _setRoomMetadata] = useState<Metadata>({});
    const [sceneMetadata, _setSceneMetadata] = useState<Metadata>({});
    const [sceneReady, setSceneReady] = useState(false);
    const [roomPermissions, setRoomPermissions] = useState<Permission[]>([]);
    const [ready, setReady] = useState(() => OBR.isReady);

    // Subscribe to OBR initialization
    useEffect(() => {
        if (OBR.isReady) {
            setReady(true);
            return;
        }
        return OBR.onReady(() => setReady(true));
    }, []);

    // Batch all initial OBR reads into a single atomic render instead of 6 cascading re-renders
    useEffect(() => {
        if (!ready) return;
        let active = true;

        const unsubParty = OBR.party.onChange(players => {
            if (active) setParty(players);
        });
        const unsubPlayer = OBR.player.onChange(newPlayer => {
            if (active) setPlayer(newPlayer);
        });
        const unsubRoomMeta = OBR.room.onMetadataChange(metadata => {
            if (active) _setRoomMetadata(metadata);
        });
        const unsubSceneMeta = OBR.scene.onMetadataChange(metadata => {
            if (active) _setSceneMetadata(metadata);
        });
        const unsubPerms = OBR.room.onPermissionsChange(permissions => {
            if (active) setRoomPermissions(permissions);
        });
        const unsubSceneReady = OBR.scene.onReadyChange(isSceneReady => {
            if (!active) return;
            if (!isSceneReady) _setSceneMetadata({});
            setSceneReady(isSceneReady);
        });

        Promise.all([
            OBR.party.getPlayers(),
            Promise.all([
                OBR.player.getId(),
                OBR.player.getConnectionId(),
                OBR.player.getRole(),
                OBR.player.getSelection(),
                OBR.player.getName(),
                OBR.player.getColor(),
                OBR.player.getSyncView(),
                OBR.player.getMetadata()
            ]),
            OBR.room.getPermissions(),
            OBR.room.getMetadata(),
            OBR.scene.isReady()
        ])
            .then(async ([players, pTuple, perms, rMeta, isSceneReady]) => {
                if (!active) return;
                const sMeta = isSceneReady ? await OBR.scene.getMetadata().catch(() => ({})) : {};
                if (!active) return;
                setParty(players);
                setPlayer({
                    id: pTuple[0],
                    connectionId: pTuple[1],
                    role: pTuple[2],
                    selection: pTuple[3],
                    name: pTuple[4],
                    color: pTuple[5],
                    syncView: pTuple[6],
                    metadata: pTuple[7]
                });
                setRoomPermissions(perms);
                _setRoomMetadata(rMeta);
                setSceneReady(isSceneReady);
                _setSceneMetadata(sMeta);
            })
            .catch(e => log_error("Unknown error:", e));

        return () => {
            active = false;
            unsubParty();
            unsubPlayer();
            unsubRoomMeta();
            unsubSceneMeta();
            unsubPerms();
            unsubSceneReady();
        };
    }, [ready]);

    useEffect(() => {
        if (!ready || !sceneReady) return;
        let active = true;
        OBR.scene
            .getMetadata()
            .then(meta => {
                if (active) _setSceneMetadata(meta);
            })
            .catch(e => log_error("Unknown error:", e));
        return () => {
            active = false;
        };
    }, [ready, sceneReady]);

    const setRoomMetadata = useCallback((metadata: Partial<Metadata>) => {
        OBR.room.setMetadata(metadata);
    }, []);

    const setSceneMetadata = useCallback((metadata: Partial<Metadata>) => {
        OBR.scene.setMetadata(metadata);
    }, []);

    const setPlayerMetadata = useCallback((metadata: Partial<Metadata>) => {
        OBR.player.setMetadata(metadata);
    }, []);

    const contextValue = useMemo(
        () => ({
            ready,
            sceneReady,
            party,
            player,
            roomMetadata,
            sceneMetadata,
            setRoomMetadata,
            setSceneMetadata,
            setPlayerMetadata,
            roomPermissions
        }),
        [
            ready,
            sceneReady,
            party,
            player,
            roomMetadata,
            sceneMetadata,
            setRoomMetadata,
            setSceneMetadata,
            setPlayerMetadata,
            roomPermissions
        ]
    );

    return <BaseOBRContext.Provider value={contextValue}>{children}</BaseOBRContext.Provider>;
}
