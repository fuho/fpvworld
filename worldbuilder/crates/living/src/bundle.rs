//! Additive `WBLW_V1\0` binary bundle codec with trailing 32-byte BLAKE3 integrity check (`LW-022`).

use crate::earthworks::{CutoutPortalHook, WaterOverrideHook};
use crate::grammars::BuildingGrammarIR;
use crate::morphology::ParcelRecord;

pub const BUNDLE_MAGIC: [u8; 8] = *b"WBLW_V1\0";
pub const BUNDLE_VERSION: u32 = 1;

#[derive(Clone, Debug, PartialEq)]
pub struct LivingBundle {
    pub parcels: Vec<ParcelRecord>,
    pub grammars: Vec<BuildingGrammarIR>,
    pub water_hooks: Vec<WaterOverrideHook>,
    pub portal_hooks: Vec<CutoutPortalHook>,
}

impl LivingBundle {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(
            36 + self.parcels.len() * 24
                + self.grammars.len() * 20
                + self.water_hooks.len() * 16
                + self.portal_hooks.len() * 16
                + 32,
        );
        out.extend_from_slice(&BUNDLE_MAGIC);
        out.extend_from_slice(&BUNDLE_VERSION.to_le_bytes());
        out.extend_from_slice(&(self.parcels.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.grammars.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.water_hooks.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.portal_hooks.len() as u32).to_le_bytes());
        out.extend_from_slice(&0u64.to_le_bytes()); // reserved header bytes -> 36 B total header

        for p in &self.parcels {
            out.extend_from_slice(&p.to_bytes());
        }
        for g in &self.grammars {
            out.extend_from_slice(&g.to_bytes());
        }
        for wh in &self.water_hooks {
            out.extend_from_slice(&wh.to_bytes());
        }
        for ph in &self.portal_hooks {
            out.extend_from_slice(&ph.to_bytes());
        }
        let digest = blake3::hash(&out);
        out.extend_from_slice(digest.as_bytes());
        out
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() < 36 + 32 {
            return Err("WBLW_V1 bundle truncated".into());
        }
        let (payload, sig) = bytes.split_at(bytes.len() - 32);
        let expected = blake3::hash(payload);
        if expected.as_bytes() != sig {
            return Err("WBLW_V1 BLAKE3 checksum mismatch".into());
        }
        if &payload[0..8] != BUNDLE_MAGIC.as_slice() {
            return Err("WBLW_V1 invalid magic header".into());
        }
        let version = u32::from_le_bytes(payload[8..12].try_into().unwrap());
        if version != BUNDLE_VERSION {
            return Err(format!("Unsupported WBLW_V1 version {version}"));
        }
        let n_p = u32::from_le_bytes(payload[12..16].try_into().unwrap()) as usize;
        let n_g = u32::from_le_bytes(payload[16..20].try_into().unwrap()) as usize;
        let n_w = u32::from_le_bytes(payload[20..24].try_into().unwrap()) as usize;
        let n_c = u32::from_le_bytes(payload[24..28].try_into().unwrap()) as usize;
        let need = 36 + n_p * 24 + n_g * 20 + n_w * 16 + n_c * 16;
        if payload.len() != need {
            return Err("WBLW_V1 payload length mismatch".into());
        }
        let mut off = 36;
        let mut parcels = Vec::with_capacity(n_p);
        for _ in 0..n_p {
            parcels.push(ParcelRecord::from_bytes(
                payload[off..off + 24].try_into().unwrap(),
            ));
            off += 24;
        }
        let mut grammars = Vec::with_capacity(n_g);
        for _ in 0..n_g {
            grammars.push(BuildingGrammarIR::from_bytes(
                payload[off..off + 20].try_into().unwrap(),
            ));
            off += 20;
        }
        let mut water_hooks = Vec::with_capacity(n_w);
        for _ in 0..n_w {
            water_hooks.push(WaterOverrideHook::from_bytes(
                payload[off..off + 16].try_into().unwrap(),
            ));
            off += 16;
        }
        let mut portal_hooks = Vec::with_capacity(n_c);
        for _ in 0..n_c {
            portal_hooks.push(CutoutPortalHook::from_bytes(
                payload[off..off + 16].try_into().unwrap(),
            ));
            off += 16;
        }
        Ok(Self {
            parcels,
            grammars,
            water_hooks,
            portal_hooks,
        })
    }
}
