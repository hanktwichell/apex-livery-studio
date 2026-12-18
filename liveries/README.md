# LMU stock paint

Select a thumbnail to open its 4096 × 4096 PSD. Use the download button on GitHub to save the file. In Paint Booth, choose **Open template file**.

The three supplied car-upgrade.mas archives contain 74 vehicle definitions pointing to 71 distinct body textures. The #397 defaults include plain panels and sparse sponsors. For the cars seen on the grid, see [Team and event liveries](#team-and-event-liveries).

Each **Body** layer holds the flattened RGB paint from the vehicle's DefaultLivery DDS. Logos and stripes are baked in. **Region** is a hidden group containing the companion material map. Smaller maps use nearest-neighbour scaling to fill the 4096 canvas. Non-opaque source alpha channels have separate hidden grayscale layers. Leave them hidden when painting. No UV coordinates were changed.

[Catalog](catalog.json) lists each vehicle filename, description and GenString, source file names and SHA-256 hashes, native map sizes, PSD hashes and available finish settings. The app does not automatically apply the JSON finish settings. Each PSD was reopened with ag-psd and compared byte for byte with the decoded RGB, prepared region and any separate alpha layers.

The 2026 Valkyrie and 2026 ELMS Corvette use their 2025 #397 textures. Keep this archive out of public builds.

## Custom Team 397

| PSD | Vehicle | File |
|---|---|---|
| [<img src="previews/397_24_z06gt3r.jpg" width="145" alt="397_24_z06gt3r">](Defaults/Corvette/397_24_z06gt3r.psd) | Corvette · Z06GT3R Custom Team #397 | [397_24_z06gt3r.psd](Defaults/Corvette/397_24_z06gt3r.psd) |
| [<img src="previews/397_25_z06gt3r.jpg" width="145" alt="397_25_z06gt3r">](Defaults/Corvette/397_25_z06gt3r.psd) | Corvette · Z06GT3R Custom Team 2025 #397 | [397_25_z06gt3r.psd](Defaults/Corvette/397_25_z06gt3r.psd) |
| [<img src="previews/397_25elms_z06gt3r.jpg" width="145" alt="397_25elms_z06gt3r">](Defaults/Corvette/397_25elms_z06gt3r.psd) | Corvette · Z06GT3R ELMS Custom Team 2025 #397 / Z06GT3R ELMS Custom Team 2026 #397 | [397_25elms_z06gt3r.psd](Defaults/Corvette/397_25elms_z06gt3r.psd) |
| [<img src="previews/397_26_z06gt3r.jpg" width="145" alt="397_26_z06gt3r">](Defaults/Corvette/397_26_z06gt3r.psd) | Corvette · Z06GT3R Custom Team 2026 #397:CS | [397_26_z06gt3r.psd](Defaults/Corvette/397_26_z06gt3r.psd) |
| [<img src="previews/397_24_296gt3.jpg" width="145" alt="397_24_296gt3">](Defaults/Ferrari/397_24_296gt3.psd) | Ferrari · 296GT3 Custom Team 2024 #397 | [397_24_296gt3.psd](Defaults/Ferrari/397_24_296gt3.psd) |
| [<img src="previews/397_25_296gt3.jpg" width="145" alt="397_25_296gt3">](Defaults/Ferrari/397_25_296gt3.psd) | Ferrari · 296GT3 Custom Team 2025 #397 | [397_25_296gt3.psd](Defaults/Ferrari/397_25_296gt3.psd) |
| [<img src="previews/397_25elms_296gt3.jpg" width="145" alt="397_25elms_296gt3">](Defaults/Ferrari/397_25elms_296gt3.psd) | Ferrari · 296GT3 ELMS Custom Team 2025 #397 | [397_25elms_296gt3.psd](Defaults/Ferrari/397_25elms_296gt3.psd) |
| [<img src="previews/397_26_296gt3.jpg" width="145" alt="397_26_296gt3">](Defaults/Ferrari/397_26_296gt3.psd) | Ferrari · 296GT3 Custom Team 2026 #397 | [397_26_296gt3.psd](Defaults/Ferrari/397_26_296gt3.psd) |
| [<img src="previews/397_26elms_296gt3.jpg" width="145" alt="397_26elms_296gt3">](Defaults/Ferrari/397_26elms_296gt3.psd) | Ferrari · 296GT3 ELMS Custom Team 2026 #397 | [397_26elms_296gt3.psd](Defaults/Ferrari/397_26elms_296gt3.psd) |
| [<img src="previews/397_25_amvalk.jpg" width="145" alt="397_25_amvalk">](Defaults/Valkyrie/397_25_amvalk.psd) | Valkyrie · AM Valkyrie Custom Team 2025 #397 / AM Valkyrie Custom Team 2026 #397 | [397_25_amvalk.psd](Defaults/Valkyrie/397_25_amvalk.psd) |

## Team and event liveries

| PSD | Vehicle | File |
|---|---|---|
| [<img src="previews/81_24_tf_lm.jpg" width="145" alt="81_24_tf_lm">](Teams/Corvette/81_24_tf_lm.psd) | Corvette · TF Sport #81:LM | [81_24_tf_lm.psd](Teams/Corvette/81_24_tf_lm.psd) |
| [<img src="previews/82_24_tf_lm.jpg" width="145" alt="82_24_tf_lm">](Teams/Corvette/82_24_tf_lm.psd) | Corvette · TF Sport #82:LM | [82_24_tf_lm.psd](Teams/Corvette/82_24_tf_lm.psd) |
| [<img src="previews/81_24_tf_wec.jpg" width="145" alt="81_24_tf_wec">](Teams/Corvette/81_24_tf_wec.psd) | Corvette · TF Sport #81:EC | [81_24_tf_wec.psd](Teams/Corvette/81_24_tf_wec.psd) |
| [<img src="previews/82_24_tf_wec.jpg" width="145" alt="82_24_tf_wec">](Teams/Corvette/82_24_tf_wec.psd) | Corvette · TF Sport #82:EC | [82_24_tf_wec.psd](Teams/Corvette/82_24_tf_wec.psd) |
| [<img src="previews/13_25_awa_lm.jpg" width="145" alt="13_25_awa_lm">](Teams/Corvette/13_25_awa_lm.psd) | Corvette · AWA Racing 2025 #13:LM / AWA Racing 2025 #13:LM2 | [13_25_awa_lm.psd](Teams/Corvette/13_25_awa_lm.psd) |
| [<img src="previews/82_25_tfs_elms.jpg" width="145" alt="82_25_tfs_elms">](Teams/Corvette/82_25_tfs_elms.psd) | Corvette · TF Sport 2025 #82:ELMS | [82_25_tfs_elms.psd](Teams/Corvette/82_25_tfs_elms.psd) |
| [<img src="previews/33_25_tfsport_lm.jpg" width="145" alt="33_25_tfsport_lm">](Teams/Corvette/33_25_tfsport_lm.psd) | Corvette · TF Sport 2025 #33:LM | [33_25_tfsport_lm.psd](Teams/Corvette/33_25_tfsport_lm.psd) |
| [<img src="previews/81_25_tfsport_lm.jpg" width="145" alt="81_25_tfsport_lm">](Teams/Corvette/81_25_tfsport_lm.psd) | Corvette · TF Sport 2025 #81:LM | [81_25_tfsport_lm.psd](Teams/Corvette/81_25_tfsport_lm.psd) |
| [<img src="previews/33_25_tfsport_wec.jpg" width="145" alt="33_25_tfsport_wec">](Teams/Corvette/33_25_tfsport_wec.psd) | Corvette · TF Sport 2025 #33:WEC | [33_25_tfsport_wec.psd](Teams/Corvette/33_25_tfsport_wec.psd) |
| [<img src="previews/81_25_tfsport_wec.jpg" width="145" alt="81_25_tfsport_wec">](Teams/Corvette/81_25_tfsport_wec.psd) | Corvette · TF Sport 2025 #81:WEC | [81_25_tfsport_wec.psd](Teams/Corvette/81_25_tfsport_wec.psd) |
| [<img src="previews/13_26_autosport_lm.jpg" width="145" alt="13_26_autosport_lm">](Teams/Corvette/13_26_autosport_lm.psd) | Corvette · 13 Autosport 2026 #13:LM | [13_26_autosport_lm.psd](Teams/Corvette/13_26_autosport_lm.psd) |
| [<img src="previews/33_26_tfsport_elms.jpg" width="145" alt="33_26_tfsport_elms">](Teams/Corvette/33_26_tfsport_elms.psd) | Corvette · TF Sport 2026 #33:ELMS | [33_26_tfsport_elms.psd](Teams/Corvette/33_26_tfsport_elms.psd) |
| [<img src="previews/2_26_tfsport_lm.jpg" width="145" alt="2_26_tfsport_lm">](Teams/Corvette/2_26_tfsport_lm.psd) | Corvette · TF Sport 2026 #2:LM | [2_26_tfsport_lm.psd](Teams/Corvette/2_26_tfsport_lm.psd) |
| [<img src="previews/33_26_tfsport_lm.jpg" width="145" alt="33_26_tfsport_lm">](Teams/Corvette/33_26_tfsport_lm.psd) | Corvette · TF Sport 2026 #33:LM | [33_26_tfsport_lm.psd](Teams/Corvette/33_26_tfsport_lm.psd) |
| [<img src="previews/34_26_tfsport_lm.jpg" width="145" alt="34_26_tfsport_lm">](Teams/Corvette/34_26_tfsport_lm.psd) | Corvette · Racing Team Turkey by TF 2026 #34:LM | [34_26_tfsport_lm.psd](Teams/Corvette/34_26_tfsport_lm.psd) |
| [<img src="previews/33_26_tfsport_wec.jpg" width="145" alt="33_26_tfsport_wec">](Teams/Corvette/33_26_tfsport_wec.psd) | Corvette · TF Sport 2026 #33:WEC | [33_26_tfsport_wec.psd](Teams/Corvette/33_26_tfsport_wec.psd) |
| [<img src="previews/34_26_tfsport_wec.jpg" width="145" alt="34_26_tfsport_wec">](Teams/Corvette/34_26_tfsport_wec.psd) | Corvette · Racing Team Turkey by TF 2026 #34:WEC | [34_26_tfsport_wec.psd](Teams/Corvette/34_26_tfsport_wec.psd) |
| [<img src="previews/86_24_gr_lm.jpg" width="145" alt="86_24_gr_lm">](Teams/Ferrari/86_24_gr_lm.psd) | Ferrari · GR Racing 2024 #86:LM | [86_24_gr_lm.psd](Teams/Ferrari/86_24_gr_lm.psd) |
| [<img src="previews/66_24_jmw_lm.jpg" width="145" alt="66_24_jmw_lm">](Teams/Ferrari/66_24_jmw_lm.psd) | Ferrari · JMW Motorsport 2024 #66:LM | [66_24_jmw_lm.psd](Teams/Ferrari/66_24_jmw_lm.psd) |
| [<img src="previews/155_24_spiritofrace_lm.jpg" width="145" alt="155_24_spiritofrace_lm">](Teams/Ferrari/155_24_spiritofrace_lm.psd) | Ferrari · Spirit Of Race 2024 #155:LM | [155_24_spiritofrace_lm.psd](Teams/Ferrari/155_24_spiritofrace_lm.psd) |
| [<img src="previews/54_24_vistaaf_lm.jpg" width="145" alt="54_24_vistaaf_lm">](Teams/Ferrari/54_24_vistaaf_lm.psd) | Ferrari · Vista AF Corse 2024 #54:LM | [54_24_vistaaf_lm.psd](Teams/Ferrari/54_24_vistaaf_lm.psd) |
| [<img src="previews/55_24_vistaaf_lm.jpg" width="145" alt="55_24_vistaaf_lm">](Teams/Ferrari/55_24_vistaaf_lm.psd) | Ferrari · Vista AF Corse 2024 #55:LM | [55_24_vistaaf_lm.psd](Teams/Ferrari/55_24_vistaaf_lm.psd) |
| [<img src="previews/54_24_vistaaf_wec.jpg" width="145" alt="54_24_vistaaf_wec">](Teams/Ferrari/54_24_vistaaf_wec.psd) | Ferrari · Vista AF Corse 2024 #54:EC | [54_24_vistaaf_wec.psd](Teams/Ferrari/54_24_vistaaf_wec.psd) |
| [<img src="previews/55_24_vistaaf_wec.jpg" width="145" alt="55_24_vistaaf_wec">](Teams/Ferrari/55_24_vistaaf_wec.psd) | Ferrari · Vista AF Corse 2024 #55:EC | [55_24_vistaaf_wec.psd](Teams/Ferrari/55_24_vistaaf_wec.psd) |
| [<img src="previews/50_25_afcorse_elms.jpg" width="145" alt="50_25_afcorse_elms">](Teams/Ferrari/50_25_afcorse_elms.psd) | Ferrari · Richard Mille AF Corse 2025 #50:ELMS | [50_25_afcorse_elms.psd](Teams/Ferrari/50_25_afcorse_elms.psd) |
| [<img src="previews/51_25_afcorse_elms.jpg" width="145" alt="51_25_afcorse_elms">](Teams/Ferrari/51_25_afcorse_elms.psd) | Ferrari · AF Corse 2025 #51:ELMS | [51_25_afcorse_elms.psd](Teams/Ferrari/51_25_afcorse_elms.psd) |
| [<img src="previews/150_25_afcorse_lm.jpg" width="145" alt="150_25_afcorse_lm">](Teams/Ferrari/150_25_afcorse_lm.psd) | Ferrari · Richard Mille AF Corse 2025 #150:LM | [150_25_afcorse_lm.psd](Teams/Ferrari/150_25_afcorse_lm.psd) |
| [<img src="previews/21_25_afcorse_lm.jpg" width="145" alt="21_25_afcorse_lm">](Teams/Ferrari/21_25_afcorse_lm.psd) | Ferrari · Vista AF Corse 2025 #21:LM | [21_25_afcorse_lm.psd](Teams/Ferrari/21_25_afcorse_lm.psd) |
| [<img src="previews/54_25_afcorse_lm.jpg" width="145" alt="54_25_afcorse_lm">](Teams/Ferrari/54_25_afcorse_lm.psd) | Ferrari · Vista AF Corse 2025 #54:LM | [54_25_afcorse_lm.psd](Teams/Ferrari/54_25_afcorse_lm.psd) |
| [<img src="previews/21_25_afcorse_wec.jpg" width="145" alt="21_25_afcorse_wec">](Teams/Ferrari/21_25_afcorse_wec.psd) | Ferrari · Vista AF Corse 2025 #21:WEC | [21_25_afcorse_wec.psd](Teams/Ferrari/21_25_afcorse_wec.psd) |
| [<img src="previews/54_25_afcorse_wec.jpg" width="145" alt="54_25_afcorse_wec">](Teams/Ferrari/54_25_afcorse_wec.psd) | Ferrari · Vista AF Corse 2025 #54:WEC | [54_25_afcorse_wec.psd](Teams/Ferrari/54_25_afcorse_wec.psd) |
| [<img src="previews/86_25_gr_elms.jpg" width="145" alt="86_25_gr_elms">](Teams/Ferrari/86_25_gr_elms.psd) | Ferrari · GR Racing 2025 #86:ELMS | [86_25_gr_elms.psd](Teams/Ferrari/86_25_gr_elms.psd) |
| [<img src="previews/66_25_jmw_elms.jpg" width="145" alt="66_25_jmw_elms">](Teams/Ferrari/66_25_jmw_elms.psd) | Ferrari · JMW Motorsport 2025 #66:ELMS | [66_25_jmw_elms.psd](Teams/Ferrari/66_25_jmw_elms.psd) |
| [<img src="previews/57_25_kessel_elms.jpg" width="145" alt="57_25_kessel_elms">](Teams/Ferrari/57_25_kessel_elms.psd) | Ferrari · Kessel Racing 2025 #57:ELMS | [57_25_kessel_elms.psd](Teams/Ferrari/57_25_kessel_elms.psd) |
| [<img src="previews/74_25_kessel_elms.jpg" width="145" alt="74_25_kessel_elms">](Teams/Ferrari/74_25_kessel_elms.psd) | Ferrari · Kessel Racing 2025 #74:ELMS | [74_25_kessel_elms.psd](Teams/Ferrari/74_25_kessel_elms.psd) |
| [<img src="previews/57_25_kessel_lm.jpg" width="145" alt="57_25_kessel_lm">](Teams/Ferrari/57_25_kessel_lm.psd) | Ferrari · Kessel Racing 2025 #57:LM | [57_25_kessel_lm.psd](Teams/Ferrari/57_25_kessel_lm.psd) |
| [<img src="previews/55_25_spiritofrace_elms.jpg" width="145" alt="55_25_spiritofrace_elms">](Teams/Ferrari/55_25_spiritofrace_elms.psd) | Ferrari · Spirit of Race 2025 #55:ELMS | [55_25_spiritofrace_elms.psd](Teams/Ferrari/55_25_spiritofrace_elms.psd) |
| [<img src="previews/193_25_ziggo_lm.jpg" width="145" alt="193_25_ziggo_lm">](Teams/Ferrari/193_25_ziggo_lm.psd) | Ferrari · Ziggo Sport Tempesta 2025 #193:LM | [193_25_ziggo_lm.psd](Teams/Ferrari/193_25_ziggo_lm.psd) |
| [<img src="previews/50_26_afcorse_elms.jpg" width="145" alt="50_26_afcorse_elms">](Teams/Ferrari/50_26_afcorse_elms.psd) | Ferrari · Richard Mille AF Corse 2026 #50:ELMS | [50_26_afcorse_elms.psd](Teams/Ferrari/50_26_afcorse_elms.psd) |
| [<img src="previews/51_26_afcorse_elms.jpg" width="145" alt="51_26_afcorse_elms">](Teams/Ferrari/51_26_afcorse_elms.psd) | Ferrari · AF Corse 2026 #51:ELMS | [51_26_afcorse_elms.psd](Teams/Ferrari/51_26_afcorse_elms.psd) |
| [<img src="previews/150_26_afcorse_lm.jpg" width="145" alt="150_26_afcorse_lm">](Teams/Ferrari/150_26_afcorse_lm.psd) | Ferrari · Richard Mille AF Corse 2026 #150:LM | [150_26_afcorse_lm.psd](Teams/Ferrari/150_26_afcorse_lm.psd) |
| [<img src="previews/21_26_afcorse_lm.jpg" width="145" alt="21_26_afcorse_lm">](Teams/Ferrari/21_26_afcorse_lm.psd) | Ferrari · Vista AF Corse 2026 #21:LM | [21_26_afcorse_lm.psd](Teams/Ferrari/21_26_afcorse_lm.psd) |
| [<img src="previews/54_26_afcorse_lm.jpg" width="145" alt="54_26_afcorse_lm">](Teams/Ferrari/54_26_afcorse_lm.psd) | Ferrari · Vista AF Corse 2026 #54:LM | [54_26_afcorse_lm.psd](Teams/Ferrari/54_26_afcorse_lm.psd) |
| [<img src="previews/21_26_afcorse_wec.jpg" width="145" alt="21_26_afcorse_wec">](Teams/Ferrari/21_26_afcorse_wec.psd) | Ferrari · Vista AF Corse 2026 #21:WEC | [21_26_afcorse_wec.psd](Teams/Ferrari/21_26_afcorse_wec.psd) |
| [<img src="previews/54_26_afcorse_wec.jpg" width="145" alt="54_26_afcorse_wec">](Teams/Ferrari/54_26_afcorse_wec.psd) | Ferrari · Vista AF Corse 2026 #54:WEC | [54_26_afcorse_wec.psd](Teams/Ferrari/54_26_afcorse_wec.psd) |
| [<img src="previews/86_26_gr_elms.jpg" width="145" alt="86_26_gr_elms">](Teams/Ferrari/86_26_gr_elms.psd) | Ferrari · GR Racing 2026 #86:ELMS | [86_26_gr_elms.psd](Teams/Ferrari/86_26_gr_elms.psd) |
| [<img src="previews/57_26_kessel_elms.jpg" width="145" alt="57_26_kessel_elms">](Teams/Ferrari/57_26_kessel_elms.psd) | Ferrari · Kessel Racing 2026 #57:ELMS | [57_26_kessel_elms.psd](Teams/Ferrari/57_26_kessel_elms.psd) |
| [<img src="previews/74_26_kessel_elms.jpg" width="145" alt="74_26_kessel_elms">](Teams/Ferrari/74_26_kessel_elms.psd) | Ferrari · Kessel Racing 2026 #74:ELMS | [74_26_kessel_elms.psd](Teams/Ferrari/74_26_kessel_elms.psd) |
| [<img src="previews/57_26_kessel_lm.jpg" width="145" alt="57_26_kessel_lm">](Teams/Ferrari/57_26_kessel_lm.psd) | Ferrari · Kessel Racing 2026 #57:LM | [57_26_kessel_lm.psd](Teams/Ferrari/57_26_kessel_lm.psd) |
| [<img src="previews/74_26_kessel_lm.jpg" width="145" alt="74_26_kessel_lm">](Teams/Ferrari/74_26_kessel_lm.psd) | Ferrari · Kessel Racing 2026 #74:LM | [74_26_kessel_lm.psd](Teams/Ferrari/74_26_kessel_lm.psd) |
| [<img src="previews/55_26_spiritofrace_elms.jpg" width="145" alt="55_26_spiritofrace_elms">](Teams/Ferrari/55_26_spiritofrace_elms.psd) | Ferrari · Spirit of Race 2026 #55:ELMS | [55_26_spiritofrace_elms.psd](Teams/Ferrari/55_26_spiritofrace_elms.psd) |
| [<img src="previews/007_25_thor_lm.jpg" width="145" alt="007_25_thor_lm">](Teams/Valkyrie/007_25_thor_lm.psd) | Valkyrie · Aston Martin THOR Team 2025 #007:LM | [007_25_thor_lm.psd](Teams/Valkyrie/007_25_thor_lm.psd) |
| [<img src="previews/009_25_thor_lm.jpg" width="145" alt="009_25_thor_lm">](Teams/Valkyrie/009_25_thor_lm.psd) | Valkyrie · Aston Martin THOR Team 2025 #009:LM | [009_25_thor_lm.psd](Teams/Valkyrie/009_25_thor_lm.psd) |
| [<img src="previews/007_25_thor_qa.jpg" width="145" alt="007_25_thor_qa">](Teams/Valkyrie/007_25_thor_qa.psd) | Valkyrie · Aston Martin THOR Team 2025 #007:QA | [007_25_thor_qa.psd](Teams/Valkyrie/007_25_thor_qa.psd) |
| [<img src="previews/009_25_thor_qa.jpg" width="145" alt="009_25_thor_qa">](Teams/Valkyrie/009_25_thor_qa.psd) | Valkyrie · Aston Martin THOR Team 2025 #009:QA | [009_25_thor_qa.psd](Teams/Valkyrie/009_25_thor_qa.psd) |
| [<img src="previews/007_25_thor_wec.jpg" width="145" alt="007_25_thor_wec">](Teams/Valkyrie/007_25_thor_wec.psd) | Valkyrie · Aston Martin THOR Team 2025 #007:EC | [007_25_thor_wec.psd](Teams/Valkyrie/007_25_thor_wec.psd) |
| [<img src="previews/009_25_thor_wec.jpg" width="145" alt="009_25_thor_wec">](Teams/Valkyrie/009_25_thor_wec.psd) | Valkyrie · Aston Martin THOR Team 2025 #009:EC | [009_25_thor_wec.psd](Teams/Valkyrie/009_25_thor_wec.psd) |
| [<img src="previews/007_26_thor_lm.jpg" width="145" alt="007_26_thor_lm">](Teams/Valkyrie/007_26_thor_lm.psd) | Valkyrie · Aston Martin THOR Team 2026 #007:LM | [007_26_thor_lm.psd](Teams/Valkyrie/007_26_thor_lm.psd) |
| [<img src="previews/009_26_thor_lm.jpg" width="145" alt="009_26_thor_lm">](Teams/Valkyrie/009_26_thor_lm.psd) | Valkyrie · Aston Martin THOR Team 2026 #009:LM | [009_26_thor_lm.psd](Teams/Valkyrie/009_26_thor_lm.psd) |
| [<img src="previews/007_26_thor_wec.jpg" width="145" alt="007_26_thor_wec">](Teams/Valkyrie/007_26_thor_wec.psd) | Valkyrie · Aston Martin THOR Team 2026 #007:WEC | [007_26_thor_wec.psd](Teams/Valkyrie/007_26_thor_wec.psd) |
| [<img src="previews/009_26_thor_wec.jpg" width="145" alt="009_26_thor_wec">](Teams/Valkyrie/009_26_thor_wec.psd) | Valkyrie · Aston Martin THOR Team 2026 #009:WEC | [009_26_thor_wec.psd](Teams/Valkyrie/009_26_thor_wec.psd) |

## Finding the other cars

The [37 paths in the supplied EXE](exe-paths.txt) identify external archives in Installed/Vehicles. The [34 remaining folders](remaining-folders.txt) include the Camaro ZL1, which has no corresponding model in the current GLB catalog. The ELMS Oreca uses car-upgrade-elms.mas. Other vehicles use car-upgrade.mas. Version numbers may change with updates.

Download [collect-lmu.html](../scripts/collect-lmu.html) and open the saved file in Chrome or Edge. Select the game's Installed/Vehicles folder. Save each ZIP. The page works locally, preserves version folders and skips the three processed cars. It sends no files.

### PowerShell option

From the repository root in Windows PowerShell, pass the game directory to the collector. Adjust the drive and library path for your Steam installation.

```powershell
.\scripts\collect-lmu-liveries.ps1 'D:\SteamLibrary\steamapps\common\Le Mans Ultimate'
```

The script copies matching upgrade archives to a new LMU-stock-archives folder in the current directory. It skips missing vehicles, refuses to overwrite files and does not upload anything. Keep collected archives out of Git.
