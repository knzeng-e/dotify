// SPDX-License-Identifier: GPL-3.0-only WITH Classpath-exception-2.0
pragma solidity ^0.8.28;

import { ERC1155 } from '@openzeppelin/contracts/token/ERC1155/ERC1155.sol';

/// Local experiment. The settlement fixture is an explicit trust boundary.
/// No real payments, access credentials, download events or live deployments.
contract ArtistCopies is ERC1155 {
  enum Route {
    Single,
    Month,
    Personhood,
    Free,
    MonthOrSingle
  }
  struct Track {
    bytes32 recording;
    Route route;
    bool included;
    uint8 proofTier;
    bytes32 masterCommitment;
  }
  struct Edition {
    bool listed;
    bool exists;
  }
  address public immutable artist;
  address public immutable runtime;
  address public immutable settlementFixture;

  mapping(bytes32 => Edition) public editions;
  mapping(bytes32 => mapping(bytes32 => bool)) public included;
  mapping(bytes32 => mapping(bytes32 => uint8)) public requiredTier;
  // A new master needs a new recording ID, even in a later edition.
  mapping(bytes32 => bytes32) public masterOf;
  mapping(uint256 => bytes32) public editionOf;
  // Changes on each real transfer, even if a copy later returns to its first holder.
  mapping(uint256 => uint256) public ownershipVersion;
  mapping(bytes32 => bool) public settled;
  // Keep the original recipient for reconciliation even if the new copy
  // moves again inside onERC1155Received. A void is permanent and has no ID.
  struct Outcome {
    uint256 copyId;
    address buyer;
    bool cancelled;
  }
  mapping(bytes32 => Outcome) public outcome;
  struct Selection {
    bytes32 recording;
    Route route;
  }
  mapping(bytes32 => Selection[]) public purchasedTracks;
  event Published(bytes32 indexed edition, bytes32 indexed manifest);
  event Issued(bytes32 indexed edition, uint256 indexed copyId);
  error Denied();
  error InvalidEdition();
  error InvalidOrder();

  constructor(address artist_, address runtime_, address settlement_) ERC1155('') {
    // Guard the fixture against accidental use on Dotify's configured networks.
    if (block.chainid != 31337 || artist_ == address(0) || runtime_ == address(0) || settlement_ == address(0) || artist_ == settlement_)
      revert Denied();
    artist = artist_;
    runtime = runtime_;
    settlementFixture = settlement_;
  }

  /// The public manifest commits to the ordered track list and version.
  /// Artists choose the purchase mask independently from the streaming route.
  /// A proof requirement travels with the record. Personal evidence never does.
  function publish(bytes32 manifest, Track[] calldata tracks) external returns (bytes32 id) {
    if (msg.sender != artist) revert Denied();
    if (manifest == bytes32(0) || tracks.length == 0 || tracks.length > 32) revert InvalidEdition();
    id = keccak256(abi.encode(block.chainid, address(this), runtime, artist, manifest, tracks));
    if (editions[id].exists) revert InvalidEdition();
    bool sale;
    for (uint256 i; i < tracks.length; ++i) {
      Track calldata t = tracks[i];
      if (t.recording == bytes32(0)) revert InvalidEdition();
      if (t.route == Route.Personhood ? (t.proofTier != 1 && t.proofTier != 2) : t.proofTier != 0) revert InvalidEdition();
      for (uint256 j; j < i; ++j) if (tracks[j].recording == t.recording) revert InvalidEdition();
      if (t.included) {
        if (t.route == Route.Free || t.masterCommitment == bytes32(0)) revert InvalidEdition();
        bytes32 original = masterOf[t.recording];
        if (original == bytes32(0)) masterOf[t.recording] = t.masterCommitment;
        else if (original != t.masterCommitment) revert InvalidEdition();
        purchasedTracks[id].push(Selection(t.recording, t.route));
        requiredTier[id][t.recording] = t.proofTier;
        included[id][t.recording] = true;
        sale = true;
      } else if (t.masterCommitment != bytes32(0)) revert InvalidEdition();
    }
    if (!sale) revert InvalidEdition();
    editions[id] = Edition(true, true);
    emit Published(id, manifest);
  }

  function purchasedTrackCount(bytes32 id) external view returns (uint256) {
    return purchasedTracks[id].length;
  }

  function closeSales(bytes32 id) external {
    if (msg.sender != artist || !editions[id].listed) revert Denied();
    editions[id].listed = false;
  }

  /// One final simulated purchase mints one unique copy. A month has no mint path.
  /// Production would first require an independent settlement adapter that
  /// verifies the order, amount, artist terms, buyer and recipient allocations.
  function issueForTest(bytes32 order, bytes32 edition, address buyer) external returns (uint256 copyId) {
    if (msg.sender != settlementFixture) revert Denied();
    if (!editions[edition].listed || buyer == address(0) || order == bytes32(0) || settled[order]) revert InvalidOrder();
    settled[order] = true;
    copyId = uint256(keccak256(abi.encode(block.chainid, address(this), edition, order)));
    if (copyId == 0 || editionOf[copyId] != bytes32(0)) revert InvalidOrder();
    editionOf[copyId] = edition;
    outcome[order] = Outcome(copyId, buyer, false);
    emit Issued(edition, copyId);
    _mint(buyer, copyId, 1, '');
  }

  /// Irreversible local cancellation before issuance. Reconciliation may
  /// release reserved credit only once the void is final on this fixture.
  function voidForTest(bytes32 order) external {
    if (msg.sender != settlementFixture) revert Denied();
    if (order == bytes32(0) || settled[order]) revert InvalidOrder();
    settled[order] = true;
    outcome[order].cancelled = true;
  }

  /// Inclusion and ownership only. Delivery must also verify requiredTier.
  function covers(address holder, uint256 copyId, bytes32 track) external view returns (bool) {
    return balanceOf(holder, copyId) == 1 && included[editionOf[copyId]][track];
  }

  // Central hook also covers operator and batch transfers. Mutate before
  // external receiver hooks. A rejected transfer reverts the entire update.
  function _update(address from, address to, uint256[] memory ids, uint256[] memory values) internal override {
    super._update(from, to, ids, values);
    if (from != address(0) && from != to) {
      for (uint256 i; i < ids.length; ++i) {
        if (values[i] > 0) ++ownershipVersion[ids[i]];
      }
    }
  }
}
